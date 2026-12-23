// The command box of a computer (Ctrl+K): one field that goes to any place, opens a title of the library, a setting or
// a download, or runs an action, by a few letters of its name (ui/cmdIndex.ts finds and orders them). Nothing typed: the
// last ones used, the places, the main actions. What it knows is read when it opens; the settings are read from the
// settings page itself, built out of sight the first time something is typed. Loaded on the first Ctrl+K.
import { h, icon, closeSheets } from './dom';
import { t } from '../i18n';
import { getSettings, updateSettings } from '../settings';
import { navigate } from '../router';
import { navPlacesAll } from './navPlaces';
import { placesIn, placeLabel } from './placeEnv';
import { openBrowser } from '../browser';
import { themeById } from '../theme/themes';
import { pushLayer } from './backstack';
import { lockedPlaces } from '../library/parentalGate';
import { activeProfile } from '../library/profiles';
import { fold } from '../util/arNorm';
import { rankCommands, makeReady, remembered, looksLikeLink, type CmdItem, type CmdHead } from './cmdIndex';
import { runAppKey } from './pcKeys';
import { appKeysOf, loadAppKeys, appComboLabel, appActionFor } from './appKeyTable';
import { comboOf } from '../player/keyTable';
import css from '../styles/cmdbox.css' with { type: 'text' };

const RECENT = 'kt.cmd.recent';
const recent = (): string[] => { try { const x = JSON.parse(localStorage.getItem(RECENT) ?? '[]') as unknown; return Array.isArray(x) ? x.filter((y): y is string => typeof y === 'string') : []; } catch { return []; } };
const keep = (id: string): void => { try { localStorage.setItem(RECENT, JSON.stringify(remembered(recent(), id))); } catch { /* full */ } };
const keyOf = (id: string): string => { const k = appKeysOf(loadAppKeys())[id]?.[0]; return k ? appComboLabel(k) : ''; };

/* ---- what it knows ---- */
/** A section parental controls have locked for this profile: neither it nor what is in it is named here. */
const shutOff = (sec: string): boolean => lockedPlaces(activeProfile().id).includes(sec);
const place = (id: string, ic: string, label: string, path: string, x: Partial<CmdItem> = {}): CmdItem => ({ id: `place:${id}`, kind: 'place', icon: ic, label, ...x, run: () => (id === 'browser' ? openBrowser() : navigate(path)) });
function places(): CmdItem[] {
  return [...navPlacesAll(getSettings()).filter((x) => !shutOff(x[0])).flatMap(([id, ic, key, path]) => {
    // (What is inside each: the table every menu of them reads, ui/placeTabs.ts. The settings' own pages are found as settings.)
    const name = t(key as 'navDownloads'); const pages = id === 'settings' ? [] : placesIn(id).filter((x) => x.path !== path && !x.key.startsWith('q:'));
    return [place(id, ic, name, path), ...pages.map((x) => place(`${id}/${x.key}`, x.icon, placeLabel(x), x.path, { sub: name, words: `${name} ${placeLabel(x)}`, inner: true }))];
  }), place('addons', 'puzzle', t('addons'), '/addons'), place('battery', 'gauge', t('batTitle'), '/battery')];
}
async function titles(): Promise<CmdItem[]> {
  const s = getSettings(); const out = new Map<string, CmdItem>(); const has = (sec: 'anime' | 'tv'): boolean => s.addons.includes(sec) && !shutOff(sec);
  const add = (kind: 'tv' | 'anime', id: string, name: string, o: { type?: string; sub?: string; image?: string; words?: string }): void => {
    const key = `title:${kind}:${id}`; if (!name || out.has(key)) return;
    out.set(key, { id: key, kind: 'title', icon: kind === 'anime' ? 'tv' : 'film', label: name, sub: o.sub, image: o.image, words: o.words, run: () => navigate(kind === 'anime' ? `/anime/${id}` : `/tv/${o.type === 'movie' ? 'movie' : 'series'}/${encodeURIComponent(id)}`) });
  };
  if (has('anime')) {
    const [al, lc] = await Promise.all([import('../anilist'), import('../anime/listCache')]); await lc.ready();
    const sec = t('navAnime');
    for (const st of ['CURRENT', 'PLANNING', 'PAUSED', 'COMPLETED', 'DROPPED', 'REPEATING']) for (const a of lc.cached<import('../anilist').Anime[]>(`list:${al.user()?.id ?? 0}:${st}`)?.v ?? []) add('anime', String(a.id), a.title, { sub: [sec, a.seasonYear].filter(Boolean).join(' · '), image: a.cover, words: [a.titleRomaji, a.titleEnglish, a.titleNative, ...(a.synonyms ?? [])].filter(Boolean).join(' ') });
  }
  if (has('tv')) for (const m of (await import('../tv/library')).watchlist()) add('tv', m.id, m.name, { type: m.type, sub: [t(m.type === 'movie' ? 'calFilm' : 'navTv'), m.year].filter(Boolean).join(' · '), image: m.poster });
  for (const c of (await import('../library/collections')).collections()) for (const x of c.items) if (has(x.kind)) add(x.kind, x.id, x.name, { type: x.type, sub: [c.name, x.year].filter(Boolean).join(' · '), image: x.poster });
  if (s.addons.includes('manga') && !shutOff('manga')) {
    // (Only what the section itself would show now: with things for adults hidden, none of them is named here either.)
    const [L, U, P] = await Promise.all([import('../manga/library'), import('../views/manga/ui'), import('../manga/policy')]); await P.ready(); const sec = t('navManga');
    for (const e of L.mangaLibrary()) { const label = U.titleOf(e.work); if (label) out.set(`title:manga:${e.workKey}`, { id: `title:manga:${e.workKey}`, kind: 'title', icon: 'book', label, sub: [sec, e.work.year].filter(Boolean).join(' · '), words: e.work.titles.map((x) => x.text).join(' '), run: () => navigate(`/manga/work/${encodeURIComponent(e.workKey)}`) }); }
  }
  return [...out.values()];
}
async function downloads(): Promise<{ items: CmdItem[]; live: number; paused: number; limits: boolean }> {
  if (shutOff('downloads')) return { items: [], live: 0, paused: 0, limits: false };
  const E = await import('../engine'); const ts = (await E.getEngine().list().catch(() => [])).filter((x) => x.meta?.kind !== 'trailer');
  const state = (x: (typeof ts)[number]): string => (x.state === 'paused' ? t('statePaused') : x.state === 'done' ? t('stateDone') : x.state === 'failed' ? t('stateFailed') : x.state === 'seeding' ? t('stateSeeding') : x.total > 0 ? `${Math.round((x.done / x.total) * 100)}%` : t('stateDownloading'));
  return { limits: E.getEngine().can.limits, live: ts.filter((x) => ['downloading', 'metadata', 'checking', 'queued'].includes(x.state)).length, paused: ts.filter((x) => x.state === 'paused').length,
    items: ts.sort((a, b) => b.addedAt - a.addedAt).map((x) => ({ id: `dl:${x.id}`, kind: 'download' as const, icon: 'download', label: E.displayName(x), hint: state(x), run: () => navigate(`/task/${encodeURIComponent(x.id)}`) })) };
}
function actions(d: { live: number; paused: number; limits: boolean } | null): CmdItem[] {
  const act = (id: string, ic: string, label: string, run: () => void, hint = '', words?: string): CmdItem => ({ id: `act:${id}`, kind: 'action', icon: ic, label, hint, words, run });
  const each = async (from: string[], how: 'pause' | 'resume'): Promise<void> => { const eng = (await import('../engine')).getEngine(); const { toast } = await import('./dom'); await Promise.all((await eng.list()).filter((x) => from.includes(x.state)).map((x) => eng[how](x.id))).catch((e) => toast(String((e as Error)?.message ?? e), 'error')); };
  const s = getSettings(); const dark = document.documentElement.dataset.ui !== 'light'; const mb = window.kurokawaTools as unknown as { mini?(q: { action: string }): Promise<unknown> } | undefined;
  return [
    act('add', 'plus', t('addDownload'), () => void import('../views/add').then((m) => m.addSheet()), 'Ctrl+N', 'magnet torrent link url'),
    ...(d?.live ? [act('pause', 'pause', t('pauseAll'), () => void each(['downloading', 'metadata', 'checking', 'queued'], 'pause'))] : []),
    ...(d?.paused ? [act('resume', 'play', t('resumeAll'), () => void each(['paused'], 'resume'))] : []),
    ...(d?.limits ? [act('slow', 'clock', t('slowModeOn'), () => void import('../views/downloadsMore').then((m) => m.setSlowMode(!getSettings().slowMode)), t(s.slowMode ? 'cmdOn' : 'cmdOff'), t('dlmSlowHint'))] : []),
    act('keys', 'keyboard', t('akShowKeys'), () => void import('./keyHints').then((m) => m.keyHintsSheet()), keyOf('showKeys')),
    act('refresh', 'refresh', t('kbReloadPage'), () => void import('./pcKeys').then((m) => m.refreshPage()), 'F5'),
    act('full', 'fullscreen', t('akFullscreen'), () => void runAppKey('fullscreen'), keyOf('fullscreen')),
    ...(mb?.mini ? [act('mini', 'mini', t('miniOpen'), () => void mb.mini!({ action: 'open' }))] : []),
    // (The other look at once; a theme that comes in one look only has none to switch to.)
    ...(themeById(s.theme)?.force ? [] : [act('look', 'moon', t(dark ? 'cmdLight' : 'cmdDark'), () => updateSettings({ uiMode: dark ? 'light' : 'dark' }), '', `${t('uiMode')} dark light theme`)]),
    act('stats', 'chart', t('dlStats'), () => void (async () => (await import('../views/downloadsMenu')).statsSheet(await (await import('../engine')).getEngine().list()))()),
  ];
}
/* The settings: the page itself, built out of sight, each of its rows read by its name — so what is found is what is
   there. Kept until the language or an add-on changes; the player's own groups arrive a moment after the page. */
let settingsKept: { for: string; items: CmdItem[] } | null = null;
const settingsFor = (): string => [document.documentElement.lang, ...getSettings().addons].join();
async function settingRows(): Promise<CmdItem[]> {
  const now = settingsFor(); if (settingsKept?.for === now) return settingsKept.items;
  const [S, G, P] = await Promise.all([import('../views/settings'), import('../views/settingsGroups'), import('../views/settingsPc')]);
  const v = S.settingsView(); await new Promise((r) => setTimeout(r, 700));
  const items: CmdItem[] = []; const had = new Set<string>();
  const put = (id: string, label: string, sub: string, sec: string, words?: string): void => { if (!label || had.has(id)) return; had.add(id); items.push({ id: `set:${id}`, kind: 'setting', icon: 'settings', label, sub, words, run: () => openSetting(sec, id === sec ? '' : label) }); };
  for (const card of v.querySelectorAll<HTMLElement>('.settings-body > .card')) {
    const name = (card.querySelector(':scope > h3')?.textContent ?? '').trim(); if (!name) continue; const band = P.bandName(P.bandOf(card.id));
    if (card.id !== 'player') put(card.id, name, band === name ? '' : band, card.id);
    for (const r of card.querySelectorAll<HTMLElement>('.row, .switch-row, label.field, .field')) {
      if (r.parentElement?.closest('.row, .switch-row, .field')) continue;
      const sub = r.closest<HTMLElement>('.set-sub')?.dataset.sub as import('../views/settingsGroups').PlayerSub | undefined; const sec = sub ? `player/${sub}` : card.id;
      if (sub) put(sec, G.titleOf(sub), name, sec);
      const label = G.rowLabel(r); put(`${sec}:${label}`, label, sub ? `${name} › ${G.titleOf(sub)}` : name, sec, r.dataset.keys);
    }
  }
  v.dispose?.(); settingsKept = { for: now, items }; return items;
}
/** A setting's page, and its row lit once the page has drawn it. */
function openSetting(sec: string, label: string): void {
  navigate(`/settings/${sec}`); if (!label) return;
  const until = performance.now() + 4000;
  const look = async (): Promise<void> => {
    const { rowLabel, lightUp } = await import('../views/settingsGroups'); const [card, sub] = sec.split('/');
    const box = [...document.querySelectorAll<HTMLElement>(`#app .settings-body > .card#${CSS.escape(card)}`)].pop(); const root = sub ? box?.querySelector<HTMLElement>(`.set-sub[data-sub="${sub}"]`) : box;
    const r = root && [...root.querySelectorAll<HTMLElement>('.row, .switch-row, .field')].find((x) => rowLabel(x) === label);
    if (!r) { if (performance.now() < until) setTimeout(() => void look(), 120); return; }
    for (let d = r.closest('details'); d; d = d.parentElement?.closest('details') ?? null) d.open = true;
    requestAnimationFrame(() => { r.scrollIntoView({ block: 'center' }); lightUp(r); r.querySelector<HTMLElement>('input, button, select, textarea')?.focus({ preventScroll: true }); });
  };
  setTimeout(() => void look(), 60);
}

/* ---- the box ---- */
const HEADS: Record<CmdHead, () => string> = { recent: () => t('cmdRecent'), place: () => t('cmdPlaces'), title: () => t('cmdTitles'), action: () => t('cmdActions'), setting: () => t('settings'), download: () => t('navDownloads'), find: () => t('search') };
let shut: (() => void) | null = null;
/** Opened, or closed when it is there already. */
export function commandBox(): void {
  if (shut) { shut(); return; }
  if (!document.getElementById('kt-cmdbox-css')) document.head.append(h('style', { id: 'kt-cmdbox-css' }, css));
  closeSheets(); const opener = document.activeElement as HTMLElement | null;
  const input = h('input', { type: 'text', class: 'cmd-in', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': 'cmd-list', 'aria-autocomplete': 'list', 'aria-label': t('akCommandBox'), placeholder: t('cmdHint'), autocomplete: 'off', spellcheck: 'false', dir: 'auto' }) as HTMLInputElement;
  const list = h('div', { class: 'cmd-list', id: 'cmd-list', role: 'listbox', 'aria-label': t('akCommandBox') });
  const key = (k: string, what: string): HTMLElement => h('span', null, h('kbd', { dir: 'ltr' }, k), what);
  const el = h('div', { class: 'sheet cmd-box', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('akCommandBox') },
    h('div', { class: 'cmd-field' }, icon('search'), input), list,
    h('div', { class: 'cmd-foot', 'aria-hidden': 'true' }, key('↑ ↓', t('cmdMove')), key('Enter', t('open')), key('Esc', t('close'))));
  const scrim = h('div', { class: 'scrim sheet-scrim', onpointerdown: (e: Event) => { e.preventDefault(); close(); } });
  let live = true; const known: Record<'base' | 'title' | 'dl' | 'set', CmdItem[]> = { base: [...places(), ...actions(null)], title: [], dl: [], set: [] };
  let rows: { item: CmdItem; el: HTMLElement }[] = []; let at = 0;
  const unLayer = pushLayer({ kind: 'dialog', back: () => { close(); return true; }, on: () => el.isConnected, name: 'commands' });
  function close(): void { if (!live) return; live = false; shut = null; unLayer(); el.remove(); scrim.remove(); if (opener?.isConnected) opener.focus({ preventScroll: true }); }
  shut = close; (el as HTMLElement & { __close?: () => void }).__close = close;
  const choose = (x: CmdItem): void => { keep(x.id); close(); x.run(); };
  const mark = (i: number, seen = true): void => {
    if (!rows.length) { input.removeAttribute('aria-activedescendant'); return; }
    at = (i + rows.length) % rows.length;
    rows.forEach((r, n) => { r.el.classList.toggle('on', n === at); r.el.setAttribute('aria-selected', String(n === at)); });
    input.setAttribute('aria-activedescendant', rows[at].el.id); if (seen) { if (at === 0) list.scrollTop = 0; else rows[at].el.scrollIntoView({ block: 'nearest' }); }
  };
  /** Looked for elsewhere: in each section that searches, and a link typed here downloaded. */
  const elsewhere = (q: string): CmdItem[] => {
    if (!q) return []; const s = getSettings(); const e = encodeURIComponent(q);
    if (looksLikeLink(q)) return [{ id: 'find:link', kind: 'action', icon: 'download', label: t('cmdGetLink'), sub: q, run: () => void import('../views/add').then((m) => m.addSheet(q)) }];
    const to = (id: string, ic: string, where: string, path: string): CmdItem => ({ id: `find:${id}`, kind: 'action', icon: ic, label: t('cmdFind', { q: `⁨${q}⁩` }), hint: where, run: () => navigate(path) });
    return [...(s.addons.includes('anime') && !shutOff('anime') ? [to('anime', 'search', t('navAnime'), `/anime?tab=search&q=${e}`)] : []), ...(s.addons.includes('tv') && !shutOff('tv') ? [to('tv', 'search', t('navTv'), `/tv?tab=search&q=${e}`)] : []), ...(s.addons.includes('manga') && !shutOff('manga') ? [to('manga', 'search', t('navManga'), `/manga/search?q=${e}`)] : []), ...(shutOff('search') ? [] : [to('torrents', 'search', t('navSearch'), `/search?q=${e}`)])];
  };
  const draw = (stay = false): void => {
    const q = input.value.trim(); const was = stay ? rows[at]?.item.id : undefined; rows = [];
    const row = (x: CmdItem): HTMLElement => {
      const n = rows.length;
      const pic = h('span', { class: `cmd-ic${x.image ? ' pic' : ''}`, 'aria-hidden': 'true' }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy', onerror: (e: Event) => { const i = e.currentTarget as HTMLElement; i.parentElement?.classList.remove('pic'); i.replaceWith(icon(x.icon)); } }) : icon(x.icon));
      const b = h('div', { class: 'cmd-row', id: `cmd-${n}`, role: 'option', 'data-id': x.id, onclick: () => choose(x), onpointermove: () => { if (at !== n) mark(n, false); } }, pic,
        h('span', { class: 'cmd-text' }, h('span', { class: 'cmd-name', dir: 'auto' }, x.label), x.sub ? h('small', { dir: 'auto' }, x.sub) : null), x.hint ? h('span', { class: 'cmd-end' }, x.hint) : null);
      rows.push({ item: x, el: b }); return b;
    };
    const groups: { kind: CmdHead; items: CmdItem[] }[] = rankCommands([...known.base, ...known.title, ...known.dl, ...known.set], q, recent());
    const more = elsewhere(q); if (more.length) { if (more[0].id === 'find:link') groups.unshift({ kind: 'find', items: more }); else groups.push({ kind: 'find', items: more }); }
    list.replaceChildren(...groups.map((g) => h('div', { class: 'cmd-group', role: 'group', 'aria-label': HEADS[g.kind]() }, h('div', { class: 'cmd-head', 'aria-hidden': 'true' }, HEADS[g.kind]()), ...g.items.map(row))));
    mark(Math.max(0, was ? rows.findIndex((r) => r.item.id === was) : 0), !stay);
  };
  let asked = false;
  input.addEventListener('input', () => {
    draw(); if (asked || !fold(input.value).trim()) return; asked = true;
    void settingRows().then((xs) => { known.set = xs; if (live) draw(true); }).catch(() => undefined);
  });
  // (A press on a heading or between the rows leaves the field its focus: the arrows and Esc are read there.)
  el.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
  el.addEventListener('keydown', (e) => {
    const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 6, PageUp: -6 }[e.key];
    if (step) { e.preventDefault(); mark(Math.abs(step) === 1 ? at + step : Math.max(0, Math.min(rows.length - 1, at + step))); }
    else if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); if (rows[at]) choose(rows[at].item); }
    else if (e.key === 'Tab') e.preventDefault(); // (The field is the only stop: the rows are the arrows'.)
    else if (e.key === 'Escape') { e.preventDefault(); if (input.value) { input.value = ''; draw(); } else close(); }
    else if (keyOfEvent(e)) { e.preventDefault(); close(); }
    e.stopPropagation();
  });
  document.body.append(scrim, el); input.focus(); draw();
  if (settingsKept?.for === settingsFor()) { known.set = settingsKept.items; asked = true; }
  void titles().then((xs) => { known.title = xs; if (live) draw(true); return makeReady(xs, () => live); }).catch(() => undefined);
  void downloads().then((d) => { known.dl = d.items; known.base = [...places(), ...actions(d)]; if (live) draw(true); return makeReady(d.items, () => live); }).catch(() => undefined);
}
/** Its own key pressed again closes it. */
const keyOfEvent = (e: KeyboardEvent): boolean => { const c = comboOf(e); return !!c && /^(Ctrl|Alt)\+|^F\d/.test(c) && appActionFor(c, loadAppKeys())?.id === 'commandBox'; };
