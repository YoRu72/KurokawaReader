// The Manga section (shown once its add-on is there): its tabs — Discover, Library, Updates, Downloads, Extensions —, the
// search, and the pages inside it. A phone has the section's name, a search button and a menu over one line of tabs; a
// computer has the tabs and the search field in its title bar. The part that runs the extensions is fetched the first
// time the section is opened, while one looks around: a line says how far it is. The pages are modules of their own,
// loaded when they are opened.
import { t } from '../i18n';
import { linked } from '../anilist';
import { back, navigate } from '../router';
import { fadeEdges, h, icon, iconButton } from '../ui/dom';
import { mangaEngine, type MangaEngine } from '../manga/engine';
import { phoneTooOld } from '../manga/phoneAge';
import { isRepoLink } from '../manga/repoLink';
import { ENGINE_HERE } from '../manga/start';
import type { Field } from './manga/search';
import { actMenu, isPc, num, styles } from './manga/ui';

export type MangaView = HTMLElement & { dispose?: () => void; /** Nothing is drawn yet (main.ts). */ unready?: () => boolean };
type Render = (host: HTMLElement, at?: string) => () => void;
type Key = Parameters<typeof t>[0];

const TABS: [string, Key, () => Promise<{ render: Render }>][] = [
  ['discover', 'tvDiscover', () => import('./manga/discover')], ['library', 'animeLibrary', () => import('./manga/library')], ['updates', 'mgsUpdates', () => import('./manga/updates')],
  ['downloads', 'navDownloads', () => import('./stages').then((m) => ({ render: (host, at) => m.renderStages(host, 'manga', at) }))], ['extensions', 'mfExt', () => import('./manga/sources')],
];
/** Pages with a bar of their own, over the whole section. */
const PAGES: Record<string, () => Promise<{ render: Render }>> = {
  history: () => import('./manga/history'), upcoming: () => import('./manga/upcoming'), stats: () => import('./manga/stats'), migrate: () => import('./manga/migrate'), work: () => import('./manga/work'), read: () => import('./manga/reader'), person: () => import('./manga/person'), backup: () => import('./manga/backup'), names: () => import('./manga/names'),
};
export const PLACES: [string, Key, string][] = [['history', 'mgsHistory', 'history'], ['upcoming', 'mgsUpcoming', 'calendar'], ['names', 'mnmTitle', 'user'], ['stats', 'dlStats', 'chart'], ['migrate', 'mgsMigrate', 'swap'], ['backup', 'mbkTitle', 'import'], ['settings', 'mgsSettings', 'settings']];

/** Works nobody has rated are asked about once the section has settled. */
let rating = false; const rate = (): void => { if (rating) return; rating = true; window.setTimeout(() => void import('../manga/rating').then((m) => m.startRatings()).catch(() => { rating = false; }), 1500); };
/** What is still missing of the library's works is gone on with where it stopped, once the section is there. (manga/fill.ts) */
let filling = false; const fill = (): void => { if (filling) return; filling = true; let left = false; try { left = !!localStorage.getItem('kt.tmp.mangaFill'); } catch { /* no storage */ } if (left) window.setTimeout(() => void import('../manga/fill').then((m) => m.wakeFill()).catch(() => { filling = false; }), 5000); };

/* ---------- what runs the extensions ---------- */
let starting: Promise<MangaEngine | null> | null = null; let part = -1; let failed = false; let often = false; const watch = new Set<() => void>(); const tell = (): void => { for (const f of [...watch]) f(); };
/** Started once; fetched first where it is not here yet. Null: there is none, or it could not be had. */
export function engineReady(again = false): Promise<MangaEngine | null> {
  const e = mangaEngine(); if (!e) return Promise.resolve(null); if (failed && again) starting = null;
  return (starting ??= (async () => {
    failed = often = false; tell(); try { await e.start((p) => { part = Math.max(0, Math.min(1, p)); tell(); }); part = -1; try { localStorage.setItem(ENGINE_HERE, '1'); } catch { /* full */ } return e; } catch (x) { failed = true; often = (x as Error)?.message === 'tooOften'; part = -1; return null; } finally { tell(); }
  })());
}
function engineLine(): { el: HTMLElement; off: () => void } {
  const el = h('div', { class: 'mgs-line', role: 'status', hidden: true });
  const draw = (): void => {
    const old = phoneTooOld(); if (old) { el.hidden = false; el.classList.add('bad'); el.replaceChildren(icon('info'), h('span', null, t('mgsOldPhone', { v: num(old) }))); return; }
    const busy = part >= 0 && part < 1 && !failed; el.hidden = !busy && !failed; el.classList.toggle('bad', failed); if (el.hidden) { el.replaceChildren(); return; }
    if (failed) { el.replaceChildren(icon('alert'), h('span', null, t(often ? 'mgsStopped' : 'mgsPartFail')), h('button', { type: 'button', class: 'btn text small', onclick: () => void engineReady(true) }, t('retry'))); return; }
    const pct = Math.floor(part * 100), said = t('mgsPart', { p: num(pct) }); const bar = el.querySelector<HTMLElement>('.mgs-line-bar > i'); if (bar) { bar.style.inlineSize = `${pct}%`; el.querySelector('span')!.textContent = said; } else el.replaceChildren(h('span', null, said), h('span', { class: 'mgs-line-bar', 'aria-hidden': 'true' }, h('i', { style: { inlineSize: `${pct}%` } })));
  };
  watch.add(draw); draw(); return { el, off: () => { watch.delete(draw); } };
}

/* ---------- told once ---------- */
const TOLD = 'kt.manga.reposTold';
/** Where the chapters come from: said once, the first time the section is opened. */
function reposCard(): HTMLElement | null {
  try { if (localStorage.getItem(TOLD)) return null; } catch { return null; } const done = (): void => { try { localStorage.setItem(TOLD, '1'); } catch { /* full */ } el.remove(); };
  const el = h('section', { class: 'mgs-told' }, h('span', { class: 'mgs-told-ic', 'aria-hidden': 'true' }, icon('puzzle')), h('p', { dir: 'auto' }, t('mangaReposNote')), h('div', { class: 'mgs-told-acts' },
    h('button', { type: 'button', class: 'btn tonal', onclick: () => { done(); navigate(isPc() ? '/manga/extensions' : '/manga/extensions/repos'); } }, t('mangaSeeRepos')), h('button', { type: 'button', class: 'btn text', onclick: done }, t('mgsGotIt')))); return el;
}

/** His AniList list looked at now and then: what was read elsewhere is marked here. */
let pulled = 0; const pull = (): void => { if (!linked() || Date.now() - pulled < 300_000) return; pulled = Date.now(); void import('../manga/sync').then((m) => m.pullList()).catch(() => { pulled = 0; }); };

/* ---------- the search field ---------- */
function searchField(pc: boolean): { el: HTMLElement; field: Field } {
  const input = h('input', { type: 'search', class: pc ? 'dc-search-input' : 'mgs-q', placeholder: t('mgsField'), 'aria-label': t('mgsField'), dir: 'auto', enterkeyhint: 'search', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' }) as HTMLInputElement; const field: Field = { input };
  const clear = iconButton('close', t('clearField'), () => { input.value = ''; clear.hidden = true; field.onInput?.(); input.focus(); }); clear.classList.add('mgs-x'); clear.hidden = true;
  input.addEventListener('input', () => { clear.hidden = !input.value; field.onInput?.(); }); input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && input.value && !e.isComposing) { e.preventDefault(); e.stopPropagation(); clear.click(); } });
  const send = (e: Event): void => { e.preventDefault(); const v = input.value.trim(); if (/^(?:https?|kurokawatools|tachiyomi|mihon):\/\//i.test(v)) { input.value = ''; clear.hidden = true; openLink(v); return; } if (field.onSubmit) field.onSubmit(); else if (v) navigate(`/manga/search?q=${encodeURIComponent(v)}`); else input.focus(); };
  const el = pc ? h('form', { class: 'dc-search kt-join mgs-find', role: 'search', onsubmit: send }, h('span', { class: 'dc-search-ic', 'aria-hidden': 'true' }, icon('search')), input, clear)
    : h('form', { class: 'mgs-find', role: 'search', onsubmit: send }, h('span', { class: 'mgs-find-ic', 'aria-hidden': 'true' }, icon('search')), input, clear);
  requestAnimationFrame(() => { clear.hidden = !input.value; }); return { el, field };
}
function openLink(u: string): void { if (isRepoLink(u)) { void import('./manga/addRepo').then((m) => m.addRepoSheet(u)); return; } void import('../manga/openLink').then((m) => m.openMangaLink(u)); }

const goPlace = (k: string): void => navigate(k === 'settings' ? '/settings/manga' : `/manga/${k}`);
const placesMenu = (e: Event, skip: string[] = []): void => actMenu(t('navManga'), PLACES.filter(([k]) => !skip.includes(k)).map(([k, label, ic]) => ({ icon: ic, label: t(label), run: () => goPlace(k) })), e);

/** A tab of the section, its search, or one of its pages. */
export function mangaView(page = 'discover', at = ''): MangaView {
  styles(); if (PAGES[page] || (page === 'library' && at)) return mangaFull(page, at);
  const pc = isPc(), search = page === 'search', tab = TABS.find(([k]) => k === page) ?? (search ? undefined : TABS[0]); const { el: line, off: offLine } = engineLine(); void engineReady(); rate(); fill(); pull();
  const body = h('div', { class: 'body anime-body', tabindex: '-1' }), find = pc || search ? searchField(pc) : null; let leave: (() => void) | null = null, gone = false;
  const tabs = h('div', { class: `chips filter-chips${pc ? '' : ' one-line tabline mgs-tabs'}`, role: 'group', 'aria-label': t('navManga') }, ...TABS.map(([k, label]) => h('button', { type: 'button', class: `chip${tab?.[0] === k ? ' on' : ''}`, 'data-tab': k, 'aria-pressed': String(tab?.[0] === k), onclick: () => { if (tab?.[0] === k && !at) body.scrollTo({ top: 0, behavior: 'smooth' }); else navigate(`/manga/${k}`, true); } }, t(label))), pc ? find!.el : null);
  const more = iconButton('more', t('more'), (e) => placesMenu(e, pc ? ['history', 'upcoming'] : [])); more.setAttribute('aria-haspopup', 'menu');
  const filter = search && !pc ? iconButton('filter', t('animeFilters'), () => undefined) : null; if (filter) { filter.classList.add('mgs-filter'); find!.field.filter = filter; }
  const bar = search && !pc ? h('header', { class: 'topbar mgs-searchbar' }, iconButton('back', t('back'), () => back('/manga')), find!.el, h('div', { class: 'topbar-actions' }, filter))
    : h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', { role: 'heading', 'aria-level': '1' }, t('navManga'))), h('div', { class: 'topbar-actions' }, ...(pc ? PLACES.slice(0, 2).map(([k, label, ic]) => iconButton(ic, t(label), () => goPlace(k))) : [iconButton('search', t('search'), () => navigate('/manga/search'))]), more));
  // (On a phone the page of the repositories has a bar of its own.)
  const own = !pc && page === 'extensions' && at === 'repos'; const root = h('div', { class: `view anime-view manga-view${search ? ' mgs-searching' : ''}${tab?.[0] === 'discover' ? ' dc-on' : ''}` }, own ? null : bar, own || (search && !pc) ? null : tabs, pc ? null : line, body, pc ? line : null) as MangaView;
  if (!pc && !own) requestAnimationFrame(() => fadeEdges(tabs)); body.append(h('div', { class: 'mgs-wait' }, h('span', { class: 'spinner' })));
  // (Left before its code was there: nothing is drawn any more.)
  const none = (): void => undefined; const load: Promise<() => void> = search ? import('./manga/search').then((m) => (gone ? none : m.render(body, at, { root, field: find!.field, engine: () => engineReady() }))) : tab![2]().then((m) => { if (gone) return none; body.replaceChildren(); return m.render(body, at || undefined); });
  void load.then((off) => {
    if (gone) { off(); return; } leave = off; const told = tab?.[0] === 'discover' ? reposCard() : null; if (told) (body.querySelector('.mgs-hero') ?? body.firstElementChild)?.after(told);
  }, (e: unknown) => { if (gone) return; console.error(e); body.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('alert')), h('h2', null, t('crashTitle')), h('button', { type: 'button', class: 'btn tonal', onclick: () => window.dispatchEvent(new Event('kt:remount')) }, t('retry')))); });
  // («/» or Ctrl+F: the search.)
  if (pc) root.addEventListener('keydown', (e) => { const el = e.target as HTMLElement; if ((e.key === '/' && !el.closest('input, textarea, select, [contenteditable]')) || (e.key === 'f' && (e.ctrlKey || e.metaKey) && !tabKeepsFind(tab?.[0]))) { e.preventDefault(); find!.field.input.focus(); find!.field.input.select(); } });
  let offNew: (() => void) | null = null; const news = tab?.[0] === 'updates' ? null : tabs.querySelector<HTMLElement>('[data-tab="updates"]'); if (news) setTimeout(() => { if (!gone) void import('./manga/updateNotice').then((m) => { if (!gone) offNew = m.freshBadge(news); }, () => undefined); }, 300);
  root.dispose = () => { gone = true; offLine(); offNew?.(); leave?.(); }; root.unready = () => !leave; return root;
}
/** (These tabs have a search field of their own.) */
const tabKeepsFind = (k: string | undefined): boolean => k === 'library' || k === 'extensions';

/** The page of one manga, the reader, or a page with a bar of its own. */
export function mangaFull(kind: string, at = ''): MangaView {
  styles(); void engineReady(); rate(); fill(); const host = h('div', { class: `view manga-host mgs-${kind}` }) as MangaView; let leave: (() => void) | null = null, gone = false;
  void (PAGES[kind] ?? TABS.find(([k]) => k === kind)?.[2] ?? PAGES.history)().then((m) => { if (!gone) leave = m.render(host, at || undefined); }, (e: unknown) => { console.error(e); if (!gone) host.replaceChildren(h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/manga')), h('div', { class: 'title' }, h('span', null, t('navManga')))), h('div', { class: 'body' }, h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('alert')), h('h2', null, t('crashTitle')), h('button', { type: 'button', class: 'btn tonal', onclick: () => window.dispatchEvent(new Event('kt:remount')) }, t('retry'))))); });
  host.dispose = () => { gone = true; leave?.(); }; host.unready = () => !leave; return host;
}
