// Sources — books browsed and fetched from the web, drawn the way Mihon draws its extensions: the sources as
// cards; the repositories of extensions the reader added (LNReader's, Mangayomi's…), each a section of its
// own with its extensions; a source as a shelf of covers with a search box, a filter sheet, chips for its
// shelves and for the tags its results share, more loading as the shelf is scrolled; a book's page with its
// details, its tags, the files to fetch — or, for Shamela and the novels, its chapters, read from the site
// or fetched whole for offline. A bell tells what came: new chapters for the novels of the library, newer
// versions of the extensions.
import { searchFormOf } from '../formats/types';
import { h, icon, iconButton, nameAsked, toast, openSheet, coverColors, pickButton, debounce, confirmSheet, type IconName } from '../ui/dom';
import { fits } from '../platform';
import { t, localDigits, getLang, countChapters, countSeconds, countHours, countBooks, countVolumes, formatBytes, formatPercent, dateLocale, listSep, formatDate, iso, signed } from '../i18n';
import { navigate, back } from '../router';
import { db, uid, FAV_TAG, TOREAD_TAG, chapterRead, type Book, type TagDef } from '../db';
import { importFiles, coverUrl } from '../library';
import { setJump } from './reader';
import { SourceError, type Source, type SourceBook, type SourceDetails, type SourceFilter, type FilterValues, type SourceTag, type SourceFile } from '../sources/types';
import { archiveSource } from '../sources/archive';
import { shamelaSource, addToLibrary, downloadBook, readBookFile, expandToc, catalogueState, buildCatalogue, isWeb, type ShamelaToc } from '../sources/shamela';
import * as link from '../sources/shamelalink';
import { passChallenge, forgetSite, openSite, openBrowser, resetBrowser } from '../sources/http';
import { listRepos, addRepo, removeRepo, refreshRepo, renameRepo, langLabel, KIND_APP, cachedVersion, pluginCode, installedItems, installExtension, uninstallExtension, addExtensionByLink, installedVersions, newer, repoErrorText, repoFailure, type Repo, type ExtItem } from '../sources/repos';
import { folderSource } from '../sources/folder';
import { buildExtIndex, searchExts, type ExtEntry, type ExtState } from '../sources/extsearch';
import { schedule, peekLog, coverSource, fullCover } from '../sources/peek';
import { SRC_PREFIX, sourceIdOf, extHandle, forgetHandle, findItem, findInLibrary, sameNovelElsewhere, addNovelToLibrary, readNovelFile, saveNovelFile, downloadNovel, forgetChapters, paceOf, setPace, checkNovel, novelToEpub, type Handle, type WebNovel } from '../sources/ext/source';
import { readStore } from '../sources/ext/sandbox';
import { timeAgo, checkedLine, isTime, checkAll, lastReport, pendingCounts, folderNews, onUpdatesChanged, isChecking, askNotifyPermission, updatePrefs, setUpdatePref, checkEvery, setCheckEvery, retryFailed, dismissChapters, dismissVolumes, followedWorks, onFollowedChanged } from '../sources/updates';
import { parseName } from '../sources/folder';
import { onHoldOrContext } from '../ui/tags';
import { langNameOf } from '../booklang';

export const SOURCES: Source[] = [archiveSource, shamelaSource];
const sourceById = (id: string) => SOURCES.find((s) => s.id === id);
const path = (src: string, o: { q?: string; shelf?: string; tags?: string[] } = {}) => { const sp = new URLSearchParams(); if (o.q) sp.set('q', o.q); if (o.shelf) sp.set('shelf', o.shelf); if (o.tags?.length) sp.set('tags', o.tags.join('\u0001')); const qs = sp.toString(); return `/sources/${src}${qs ? `?${qs}` : ''}`; };
const bookPath = (src: string, id: string) => `/sources/${src}/book/${encodeURIComponent(id)}`;
const isExt = (id: string) => id.startsWith(SRC_PREFIX);
const shelfLabel = (s: SourceTag) => (s.id === 'popular' ? t('shelfPopular') : s.id === 'latest' ? t('shelfLatest') : s.label);

/* ---------- filters kept per source ---------- */
function filterValues(src: Source): FilterValues {
  const base: FilterValues = {}; for (const f of src.filters()) base[f.id] = f.value;
  try { return { ...base, ...(JSON.parse(localStorage.getItem(`kr.src.${src.id}.filters`) ?? '{}') as FilterValues) }; } catch { return base; }
}
function saveFilters(src: Source, v: FilterValues): void { localStorage.setItem(`kr.src.${src.id}.filters`, JSON.stringify(v)); }

/** How many of the library's books from a folder source lie under a shelf (any depth): counted once for all the
 *  shelves when the library's list changes, not by a pass over it for every card. */
const shelfCounts = new WeakMap<Map<string, string>, { size: number; counts: Map<string, number> }>();
function inShelf(lib: Map<string, string>, shelf: string): number {
  let c = shelfCounts.get(lib);
  if (!c || c.size !== lib.size) {
    const counts = new Map<string, number>();
    for (const k of lib.keys()) {
      if (!k.startsWith('f:')) continue;
      const parts = k.slice(2).split('/');
      for (let i = 1; i < parts.length; i++) { const pre = parts.slice(0, i).join('/'); counts.set(pre, (counts.get(pre) ?? 0) + 1); }
    }
    c = { size: lib.size, counts }; shelfCounts.set(lib, c);
  }
  return c.counts.get(shelf) ?? 0;
}

/* ---------- results kept for the way back ---------- */
interface Cached { items: SourceBook[]; page: number; hasMore: boolean; tags: SourceTag[]; title?: string; scroll: number }
const cache = new Map<string, Cached>();

const DIR_PREFIX = 'dir:';
const isDir = (id: string) => id.startsWith(DIR_PREFIX);
/** The source of a web folder the reader added, by its id. */
async function folderSourceFor(srcId: string): Promise<Source> {
  const repo = (await listRepos()).find((r) => (r.kind === 'folder' || r.kind === 'site') && `${DIR_PREFIX}${r.key}` === srcId);
  if (!repo) throw new SourceError('noRepo', 'parse');
  if (repo.kind === 'site') { const { ranobeSource } = await import('../sources/ranobe'); return ranobeSource(repo); }
  return folderSource(repo);
}



/** The AniList tracking button of a title on its source (as Mihon has it on an entry's page): for web folders
 *  and the extensions, not for archive.org or Shamela, whose books are no manga or novel entries. It opens the
 *  tracking sheet of the title's book in the library; a title not yet there must be added first. */
function trackButton(srcId: string, bookId: () => Promise<string | undefined>, after: () => void): HTMLElement | null {
  if (srcId === archiveSource.id || srcId === shamelaSource.id) return null;
  const btn = h('button', { type: 'button', class: 'btn tonal src-track' }, icon('globe'), t('tracking')) as HTMLButtonElement;
  const label = async () => { const id = await bookId(); const b = id ? await db.getBook(id) : undefined; btn.replaceChildren(icon('globe'), b?.track ? t('tracked') : t('tracking')); btn.classList.toggle('on', !!b?.track); };
  btn.addEventListener('click', async () => {
    const { anilistOn, linked } = await import('../anilist');
    if (!anilistOn()) { toast(t('trackTurnOn')); navigate('/settings'); return; }
    if (!linked()) { await (await import('../ui/anilistlink')).anilistSignIn(() => undefined); if (!linked()) return; }
    const id = await bookId(); const b = id ? await db.getBook(id) : undefined;
    if (!b) { toast(t('trackAddFirst')); return; }
    const { trackSheet } = await import('../ui/track');
    trackSheet(b, () => { void label(); after(); });
  });
  void label();
  return btn;
}

/** A title copied by a long press (the selection handles stay off it, as in Mihon); the text copied is the
 *  element's own. */
function copyOnHold(el: HTMLElement, text?: () => string): HTMLElement {
  el.classList.add('copy-hold');
  onHoldOrContext(el, () => { const v = (text ? text() : el.textContent ?? '').trim(); if (!v) return; void navigator.clipboard.writeText(v).then(() => toast(t('copiedTitle')), () => toast(t('copyTextFailed'), 'error')); });
  return el;
}

export function sourcesView(srcId?: string, bookId?: string, q?: string, shelf?: string, tags?: string[]): HTMLElement & { dispose?: () => void } {
  if (srcId === ALL) return globalSearchView(q ?? '');
  if (srcId && isExt(srcId)) return lazy(async () => { const hnd = await extHandle(srcId); return bookId ? detailsView(hnd.source, bookId, hnd) : browseView(hnd.source, q ?? '', shelf, tags ?? [], hnd); }, srcId);
  if (srcId && isDir(srcId)) return lazy(async () => { const src = await folderSourceFor(srcId); return bookId ? detailsView(src, bookId) : browseView(src, q ?? '', shelf, tags ?? []); }, srcId);
  const src = srcId ? sourceById(srcId) : undefined;
  if (src && bookId) return detailsView(src, bookId);
  if (src) return browseView(src, q ?? '', shelf, tags ?? []);
  return hubView();
}

/** A view that comes once an extension is running: a shell with a spinner, then the view — or the error. */
function lazy(make: () => Promise<HTMLElement & { dispose?: () => void }>, srcId: string): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'library-body' }, h('div', { class: 'center' }, h('div', { class: 'spinner' }), t('loadingExtension')));
  const shell = h('div', { class: 'view sources-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/sources')), h('div', { class: 'title' }, t('sources'))), body) as HTMLElement & { dispose?: () => void };
  let inner: (HTMLElement & { dispose?: () => void }) | null = null; let gone = false;
  shell.dispose = () => { gone = true; inner?.dispose?.(); };
  const run = () => make().then((el) => { if (gone) { el.dispose?.(); return; } inner = el; shell.replaceChildren(...Array.from(el.childNodes)); shell.dispose = () => { gone = true; el.dispose?.(); }; }).catch((e) => {
    if (gone) return;
    body.replaceChildren();
    const err = e as SourceError;
    const el = h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon(isDir(srcId) ? 'folder' : 'puzzle')), h('p', null, err instanceof SourceError && err.kind === 'parse' && /noExtension|notRunnable|noRepo/.test(err.message) ? t(err.message === 'notRunnable' ? 'extNotRunnable' : 'extGone') : describe(e)));
    const siteOf = async () => (isDir(srcId) ? (await folderSourceFor(srcId)).site : (await findItem(srcId))?.item.url);
    const again = () => { body.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' }))); forgetHandle(srcId); void run(); };
    el.append(...errorActions(e, () => siteOf().then((u) => u ?? ''), again));
    body.append(el);
  });
  void run();
  return shell;
}

/* ---------- one search, every source (LNReader's and Mihon's global search) ---------- */
const ALL = '~all';
function globalSearchView(q0: string): HTMLElement & { dispose?: () => void } {
  newCoverScreen();
  const body = h('div', { class: 'library-body global-search' });
  const input = h('input', { type: 'search', class: 'src-search', value: q0, placeholder: t('searchAllSources'), dir: 'auto', enterkeyhint: 'search' }) as HTMLInputElement;
  // (A link pasted in opens the page it names: see sources/linkopen.)
  const form = h('form', { class: 'gs-form', onsubmit: (e: Event) => { e.preventDefault(); const q = input.value.trim(); if (!q) return; if (/^https?:\/\/\S+$/i.test(q)) { void import('../sources/linkopen').then((m) => m.openShared(q)); return; } navigate(path(ALL, { q }), true); } }, input);
  const root = h('div', { class: 'view sources-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/sources')), h('div', { class: 'title' }, t('searchAllSources'))), form, body) as HTMLElement & { dispose?: () => void };
  let gone = false; root.dispose = () => { gone = true; };
  if (!q0.trim()) { body.append(h('p', { class: 'hint gs-hint' }, t('searchAllHint'))); setTimeout(() => input.focus(), 50); return root; }
  void (async () => {
    // Every runnable extension the reader has added, then the built-in catalogues.
    const repos = await listRepos().catch(() => [] as Repo[]);
    const list: { id: string; name: string; sub: string; get: () => Promise<{ src: Source; hnd?: Handle }> }[] = [];
    for (const r of repos) if (r.kind !== 'folder') for (const i of installedItems(r).filter((x) => x.runnable)) { const id = sourceIdOf(r, i); list.push({ id, name: i.name, sub: langLabel(i.lang), get: async () => { const hnd = await extHandle(id); return { src: hnd.source, hnd }; } }); }
    for (const s of SOURCES) if (!(s.needsApp && isWeb())) list.push({ id: s.id, name: s.name, sub: s.site.replace(/^https?:\/\//, ''), get: async () => ({ src: s }) });
    if (!list.length) { body.append(h('p', { class: 'hint' }, t('noReposYet'))); return; }
    const found = h('div', { class: 'gs-found' }), empty = h('div', { class: 'gs-empty' });
    const status = h('p', { class: 'hint gs-status' });
    body.append(status, found, empty);
    let done = 0;
    const say = () => { status.textContent = done < list.length ? t('searchingSources', { n: localDigits(done), total: localDigits(list.length) }) : ''; status.hidden = done >= list.length; };
    say();
    const sections = list.map((x) => {
      const row = h('div', { class: 'gs-row' }, h('div', { class: 'spinner small' }));
      const sec = h('section', { class: 'gs-section' }, h('button', { type: 'button', class: 'gs-head', onclick: () => navigate(path(x.id, { q: q0 })) }, h('b', { dir: 'auto' }, x.name), h('small', null, x.sub), h('span', { class: 'spacer' }), icon('arrowRight')), row);
      found.append(sec);
      return { x, sec, row };
    });
    const { pool } = await import('../sources/http');
    await pool(sections, 3, async ({ x, sec, row }) => {
      try {
        const { src, hnd } = await x.get();
        const base: FilterValues = {}; for (const f of src.filters()) base[f.id] = f.value;
        const page = await src.browse(q0, base, 1);
        if (gone) return;
        const items = page.items.filter((b) => !b.shelf).slice(0, 12);
        if (!items.length) { sec.classList.add('none'); row.replaceChildren(h('p', { class: 'hint' }, t('noResults'))); empty.append(sec); }
        else row.replaceChildren(...items.map((b) => {
          const [c1, c2] = coverColors(b.title);
          const card = h('button', { type: 'button', class: 'gs-card', title: b.title, onclick: () => navigate(bookPath(x.id, b.id)) },
            h('div', { class: 'src-cover', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, b.cover ? coverImg(b.cover, hnd) : h('span', { class: 'src-cover-title', dir: 'auto' }, b.title)),
            h('span', { class: 'gs-title', dir: 'auto' }, b.title));
          return card;
        }));
      } catch (e) {
        if (gone) return;
        sec.classList.add('none'); row.replaceChildren(h('p', { class: 'hint warn' }, describe(e))); empty.append(sec);
      } finally { done++; if (!gone) say(); }
    });
  })();
  return root;
}

/* ---------- the hub ---------- */
function hubView(): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'library-body sources-hub' });
  const bell = iconButton('bell', t('srcWhatsNew'), () => updatesSheet(() => void drawBell()));
  bell.classList.add('bell-btn'); bell.hidden = true;
  const actions = h('div', { class: 'topbar-actions' }, iconButton('search', t('searchAllSources'), () => navigate(path(ALL))), bell, iconButton('plus', t('addRepo'), () => addRepoSheet(() => void drawRepos())));
  const root = h('div', { class: 'view sources-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/settings')), h('div', { class: 'title' }, t('sources')), actions), body) as HTMLElement & { dispose?: () => void };
  const off = onUpdatesChanged(() => void drawBell());
  const offFollow = onFollowedChanged(() => void drawBell());
  // On a computer: «/» or Ctrl+F reaches the extension search (not while a sheet is open, nor from a field).
  const onKey = (e: KeyboardEvent): void => {
    if (!root.isConnected) { window.removeEventListener('keydown', onKey, true); return; }
    const tg = e.target as HTMLElement | null; const typing = !!tg && (/^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName) || tg.isContentEditable);
    const slash = e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !typing; const find = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f';
    if ((!slash && !find) || e.defaultPrevented || !fits('computer') || document.querySelector('.sheet')) return;
    const field = root.querySelector<HTMLInputElement>('.ext-search-field'); if (!field) return;
    e.preventDefault(); e.stopPropagation(); field.focus(); field.select();
  };
  window.addEventListener('keydown', onKey, true);
  root.dispose = () => { off(); offFollow(); window.removeEventListener('keydown', onKey, true); };
  // (The bell is there only while something waits to be seen, and only for works that are followed.)
  const drawBell = async () => {
    const c = await pendingCounts().catch(() => ({ chapters: 0, books: 0, extensions: 0, series: 0, followed: 0 }));
    const n = c.followed ? c.books + c.extensions + c.series : 0;
    bell.querySelector('.count')?.remove();
    if (n) bell.append(h('span', { class: 'count' }, localDigits(n)));
    bell.hidden = !n;
    bell.classList.toggle('busy', isChecking());
  };
  void drawBell();
  // The reader's own sources first — the hint and the ways to add one on top when there is none yet — the
  // built-in catalogues after them.
  const reposBox = h('div', { class: 'repos' }); body.append(reposBox);
  const drawRepos = async () => {
    const repos = await listRepos();
    reposBox.replaceChildren();
    if (!repos.length) {
      reposBox.append(h('div', { class: 'repos-empty-box' }, h('p', { class: 'hint repos-empty' }, t('noReposYet')),
        h('div', { class: 'repos-add-row' },
          h('button', { type: 'button', class: 'btn tonal small', onclick: () => addRepoSheet(() => void drawRepos(), 'repo') }, icon('puzzle'), t('addRepoKind')),
          h('button', { type: 'button', class: 'btn tonal small', onclick: () => addRepoSheet(() => void drawRepos(), 'ext') }, icon('plus'), t('addExtKind')),
          h('button', { type: 'button', class: 'btn tonal small', onclick: () => addRepoSheet(() => void drawRepos(), 'folder') }, icon('folder'), t('addFolderKind')))));
      return;
    }
    // (Folders of books apart from the repositories of extensions: two kinds of source, said so.)
    const folders = repos.filter((r) => r.kind === 'folder' || r.kind === 'site'); const exts = repos.filter((r) => r.kind !== 'folder' && r.kind !== 'site');
    if (folders.length) { reposBox.append(h('h3', { class: 'section-title' }, t('webFoldersTitle'))); for (const r of folders) reposBox.append(folderSection(r, () => void drawRepos())); }
    if (exts.length) {
      // (One search over the extensions of all of them, above; the repositories themselves step aside while it is in use.)
      const tree = h('div', { class: 'repos-tree' }, h('h3', { class: 'section-title' }, t('repos')), ...exts.map((r) => repoSection(r, () => void drawRepos())));
      reposBox.append(extSearch(exts, () => void drawRepos(), tree), tree);
    }
    // (Light novels trending on AniList, a tap from a search of the reader's sources — once there are some.)
    // (Only for a reader who linked an AniList account: the rows are AniList's.)
    if ((exts.length || folders.length) && (await import('../anilist').then((al) => al.anilistOn() && !!al.user()).catch(() => false))) reposBox.append(discoverBox());
  };
  void drawRepos();
  body.append(h('h3', { class: 'section-title' }, t('catalogsTitle')), h('p', { class: 'hint catalog-hint' }, t('sourcesHint')));
  for (const s of SOURCES) {
    const card = h('article', { class: 'source-card' });
    const head = h('button', { type: 'button', class: 'source-head', onclick: () => navigate(path(s.id)) },
      h('span', { class: 'source-icon' }, icon(s.id === 'archive' ? 'library' : 'books')),
      h('span', { class: 'source-text' }, h('b', { dir: 'auto' }, s.name), h('small', null, s.site.replace(/^https?:\/\//, ''))),
      icon('chevronRight'));
    card.append(head, h('p', { class: 'source-desc', dir: 'auto' }, s.description));
    if (s.id === 'shamela') card.append(shamelaStatus());
    if (s.needsApp && isWeb()) card.append(h('p', { class: 'hint warn' }, t('sourceNeedsApp')));
    body.append(card);
  }
  return root;
}

/** Discover: rows of light novels from AniList (trending, popular, best rated); a tap searches every source. */
function discoverBox(): HTMLElement {
  const box = h('section', { class: 'discover' }, h('h3', { class: 'section-title' }, t('discover')));
  const rows = h('div', { class: 'discover-rows' }, h('div', { class: 'spinner small' }));
  box.append(rows);
  void import('../sources/discover').then((m) => m.discover()).then((got) => {
    rows.replaceChildren(...(['trending', 'popular', 'top'] as const).filter((k) => got[k]?.length).map((k) => h('div', { class: 'discover-row' },
      h('h4', null, t(k === 'trending' ? 'discoverTrending' : k === 'popular' ? 'discoverPopular' : 'discoverTop')),
      h('div', { class: 'migrate-hits' }, ...got[k].map((x) => {
        const [c1, c2] = coverColors(x.title);
        return h('button', { type: 'button', class: 'migrate-hit', title: x.alt ?? x.title, onclick: () => navigate(path(ALL, { q: x.title })) },
          h('span', { class: 'migrate-cover', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, x.cover ? h('img', { src: x.cover, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null, x.score ? h('small', { class: 'discover-score' }, formatPercent(x.score)) : null),
          h('span', { class: 'migrate-name', dir: 'auto' }, x.title));
      })))));
    if (!rows.childElementCount) rows.append(h('p', { class: 'hint' }, t('discoverOffline')));   // (no heading over nothing)
  }).catch(() => { rows.replaceChildren(h('p', { class: 'hint' }, t('discoverOffline'))); });
  return box;
}

/** Shamela's two helpers: the sign-in to وصلة الشاملة, and the catalogue of titles kept on the device. */
function shamelaStatus(): HTMLElement {
  const box = h('div', { class: 'source-status' });
  const draw = async () => {
    box.replaceChildren();
    const on = link.isConnected();
    box.append(h('div', { class: 'source-row' },
      icon(on ? 'check' : 'user'),
      h('span', { class: 'grow' }, h('b', null, 'وصلة الشاملة (shamela.link)'), h('small', null, on ? t('shamelaLinkOn') : t('shamelaLinkOff'))),
      on ? h('button', { type: 'button', class: 'btn small', onclick: () => { link.disconnect(); void draw(); } }, t('signOut'))
        : h('button', { type: 'button', class: 'btn small primary', onclick: () => void link.connect().catch((e) => toast(describe(e), 'error')) }, icon('user'), t('signIn'))));
    const st = await catalogueState();
    const row = h('div', { class: 'source-row' });
    const status = h('small', null, st ? t('catalogueState', { n: localDigits(st.books), when: formatDate(st.at) }) : t('catalogueNone'));
    const bar = h('span'); const track = h('div', { class: 'progress-bar', hidden: true }, bar);
    const btn = h('button', { type: 'button', class: 'btn small' + (st ? '' : ' tonal'), onclick: async () => {
      btn.disabled = true; track.hidden = false; let live = true; const off = () => { live = false; }; window.addEventListener('hashchange', off, { once: true });
      try { const n = await buildCatalogue((d, tot) => { bar.style.width = `${(d / tot) * 100}%`; status.textContent = t('catalogueFetching', { n: localDigits(d), total: localDigits(tot) }); }, () => live); toast(t('catalogueDone', { n: localDigits(n) })); }
      catch (e) { toast(describe(e), 'error'); }
      finally { btn.disabled = false; track.hidden = true; void draw(); }
    } }, icon('download'), st ? t('catalogueUpdate') : t('catalogueFetch'));
    row.append(icon('books'), h('span', { class: 'grow' }, h('b', null, t('catalogue')), status, track), btn);
    box.append(row);
  };
  void draw();
  return box;
}

/* ---------- repositories ---------- */
/** A repo as a parent: its name and app on a head that opens and closes it; under it, the extensions the
 *  reader added from it as children (cards that open), and a button to add more from the repo's list. An
 *  extension added by its own link is a repo of one, shown the same way. */
function repoSection(r: Repo, redraw: () => void): HTMLElement {
  const sec = h('section', { class: 'repo-section repo-tree' });
  const kind = KIND_APP[r.kind];
  const runnable = r.items.filter((i) => i.runnable);
  const mine = installedItems(r).filter((i) => i.runnable);
  const openKey = `kr.repo.open.${r.key}`;
  let open = localStorage.getItem(openKey) !== '0';
  const menu = iconButton('more', t('more'), () => repoMenu(r, redraw));
  const novels = r.items.filter((i) => i.itemType === 'novel').length;
  const stats = r.single ? t('extSingle') : runnable.length ? t('repoTreeStats', { n: localDigits(mine.length), total: localDigits(runnable.length) }) : novels ? t('repoStatsNotRunnable', { n: localDigits(novels), app: kind }) : t('repoStatsOther', { n: localDigits(r.items.length), app: kind });
  const head = h('button', { type: 'button', class: 'source-head repo-head-btn', 'aria-expanded': String(open), onclick: () => { open = !open; localStorage.setItem(openKey, open ? '1' : '0'); head.setAttribute('aria-expanded', String(open)); kids.hidden = !open; } },
    h('span', { class: 'source-icon' }, icon(r.single ? 'puzzle' : 'folder')),
    h('span', { class: 'source-text' }, h('b', { dir: 'auto' }, r.name), h('small', null, `${kind} · ${stats}`)),
    h('span', { class: 'repo-chevron' }, icon('chevronDown')));
  sec.append(h('div', { class: 'repo-head' }, head, menu));
  if (r.error) sec.append(h('p', { class: 'hint warn', dir: 'auto' }, repoErrorText(r.error)));
  const kids = h('div', { class: 'repo-kids', hidden: !open });
  if (!runnable.length) kids.append(h('p', { class: 'hint' }, novels ? t('extNotRunnable') : t('repoNoNovels', { app: kind })));
  else {
    const grid = h('div', { class: 'ext-grid' });
    for (const i of mine) grid.append(extCard(r, i, redraw));
    if (mine.length) kids.append(grid); else kids.append(h('p', { class: 'hint' }, t('repoNoneAdded')));
    if (!r.single && runnable.length > mine.length) kids.append(h('button', { type: 'button', class: 'btn tonal small ext-add-btn', onclick: () => extensionPicker(r, redraw) }, icon('plus'), t('addExtensions', { n: localDigits(runnable.length - mine.length) })));
  }
  sec.append(kids);
  return sec;
}
/** The repo's list, to add extensions from: a search box and language chips over its extensions, each with
 *  an «Add» (its code fetched and kept) or a tick. */
function extensionPicker(r: Repo, redraw: () => void): void {
  const sh = openSheet(r.name, t('close'), { stack: true });
  const items = r.items.filter((i) => i.runnable);
  const langs = new Map<string, number>(); for (const i of items) langs.set(langLabel(i.lang), (langs.get(langLabel(i.lang)) ?? 0) + 1);
  let lang = ''; let needle = ''; let changed = false;
  const list = h('div', { class: 'ext-pick-list' });
  const have = new Set(installedItems(r).map((i) => i.id));
  const draw = () => {
    list.replaceChildren();
    const shown = items.filter((i) => (!lang || langLabel(i.lang) === lang) && (!needle || searchFormOf(i.name).includes(searchFormOf(needle).trim())));
    for (const i of shown.slice(0, 300)) {
      const [c1, c2] = coverColors(i.name);
      const btn = h('button', { type: 'button', class: 'btn small' + (have.has(i.id) ? ' tonal' : ' primary') }, icon(have.has(i.id) ? 'check' : 'plus'), have.has(i.id) ? t('addedMark') : t('add')) as HTMLButtonElement;
      btn.addEventListener('click', async () => {
        if (have.has(i.id)) return;
        btn.disabled = true; btn.replaceChildren(h('span', { class: 'spinner small' }));
        try { await installExtension(r, i); have.add(i.id); changed = true; btn.className = 'btn small tonal'; btn.replaceChildren(icon('check'), t('addedMark')); }
        catch (e) { btn.className = 'btn small primary'; btn.replaceChildren(icon('plus'), t('add')); toast(describe(e), 'error'); }
        finally { btn.disabled = false; }
      });
      list.append(h('div', { class: 'ext-pick-row' },
        h('span', { class: 'ext-icon', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, i.icon ? h('img', { src: i.icon, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : icon('puzzle')),
        h('span', { class: 'ext-text grow' }, h('b', { dir: 'auto' }, i.name), h('small', null, `${langLabel(i.lang)} · ${i.version}${i.nsfw ? ' · 18+' : ''}`)),
        btn));
    }
    if (shown.length > 300) list.append(h('p', { class: 'hint' }, t('andMore', { n: localDigits(shown.length - 300) })));
    if (!shown.length) list.append(h('p', { class: 'hint' }, t('noResults')));
  };
  if (langs.size > 1) {
    const chips = h('div', { class: 'folder-chips ext-langs' });
    const all = h('button', { type: 'button', class: 'chip on', onclick: () => { lang = ''; chips.querySelectorAll('.chip').forEach((c) => c.classList.remove('on')); all.classList.add('on'); draw(); } }, h('span', null, t('allShelves')));
    chips.append(all);
    for (const [l, n] of [...langs.entries()].sort((a, b) => b[1] - a[1])) { const c = h('button', { type: 'button', class: 'chip', onclick: () => { lang = l; chips.querySelectorAll('.chip').forEach((x) => x.classList.remove('on')); c.classList.add('on'); draw(); } }, h('span', null, l), h('small', null, ` ${localDigits(n)}`)); chips.append(c); }
    sh.body.append(chips);
  }
  if (items.length > 8) sh.body.append(h('input', { type: 'search', class: 'src-search ext-find', placeholder: t('findExtension'), dir: 'auto', oninput: (e: Event) => { needle = (e.target as HTMLInputElement).value.trim().toLowerCase(); draw(); } }));
  sh.body.append(list);
  draw();
  void import('../ui/pdftools').then((m) => m.onSheetClosed(sh.el, () => { if (changed) redraw(); }));
}
/** A web folder the reader added: a source card like the built-in ones, opening its root. */
function folderSection(r: Repo, redraw: () => void): HTMLElement {
  const address = r.folder ?? r.url;
  let where = address; try { const u = new URL(address); where = `${u.host}${u.pathname === '/' ? '' : decodeURIComponent(u.pathname).replace(/\/$/, '')}`; } catch { /* as given */ }
  const card = h('article', { class: 'source-card folder-card' });
  const head = h('button', { type: 'button', class: 'source-head', onclick: () => navigate(path(`${DIR_PREFIX}${r.key}`)) },
    h('span', { class: 'source-icon' }, icon('folder')),
    h('span', { class: 'source-text' }, h('b', { dir: 'auto' }, r.name), h('small', { dir: 'ltr' }, where)),
    icon('chevronRight'));
  card.append(h('div', { class: 'repo-head' }, head, iconButton('more', t('more'), () => repoMenu(r, redraw))), h('p', { class: 'source-desc', dir: 'auto' }, r.kind === 'site' ? t('ranobeDesc') : t('folderSourceDesc')));
  if (r.error) card.append(h('p', { class: 'hint warn', dir: 'auto' }, repoErrorText(r.error)));
  return card;
}
/** The extension's own menu: its site, an update when there is one, opening it, its removal. `changed` runs after an
 *  update or a removal. */
function extMenu(r: Repo, i: ExtItem, changed: () => void): void {
  const sh = openSheet(i.name, t('close'));
  sh.body.append(h('p', { class: 'hint', dir: 'ltr' }, i.site || i.url));
  const rows = h('div', { class: 'dest-list' });
  void cachedVersion(r, i).then((v) => { if (v && v !== i.version) rows.prepend(h('button', { type: 'button', class: 'dest-row', onclick: async () => { sh.close(); try { await pluginCode(r, i, true); forgetHandle(sourceIdOf(r, i)); toast(t('extUpdated', { name: i.name })); changed(); } catch (e) { toast(describe(e), 'error'); } } }, icon('download'), h('span', { class: 'name' }, t('update'), ' ', h('small', null, fromTo(v, i.version))))); });
  rows.append(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); navigate(path(sourceIdOf(r, i))); } }, icon('play'), h('span', { class: 'name' }, t('open'))));
  rows.append(h('button', { type: 'button', class: 'dest-row danger', onclick: async () => { if (!await confirmSheet({ title: t('removeExt'), lines: [t('removeExtConfirm', { name: i.name })], ok: t('removeExt') })) return; sh.close(); await uninstallExtension(r, i); forgetHandle(sourceIdOf(r, i)); toast(t('extRemoved')); changed(); } }, icon('trash'), h('span', { class: 'name' }, t('removeExt'))));
  sh.body.append(rows);
}
/** Why an extension does not run here, in words. */
const extNote = (i: ExtItem): string => i.runnable ? '' : i.note === 'notNovel' ? t('extNotNovel') : i.note === 'dartExtension' ? t('extDart') : i.note === 'luaExtension' ? t('extLua') : i.note === 'apkExtension' ? t('extApk') : i.note === 'iosModule' ? t('extIos') : t('extNotRunnable');
/** One search over the extensions of every repository added: by name (folded, as the glossary's search is), by language
 *  (its code or its name in the interface language) and by the repository's name; one flat list, best match first, each
 *  row with its state and the action for it. Reads what is kept; asks nothing of the network. */
function extSearch(repos: Repo[], redraw: () => void, tree: HTMLElement): HTMLElement {
  const BATCH = 40;
  const names = (() => { try { return new Intl.DisplayNames([getLang()], { type: 'language' }); } catch { return null; } })();
  const langName = (c: string): string => { if (!names || !/^[a-z]{2,3}([-_][a-z]{2,4})?$/i.test(c.trim())) return ''; try { return names.of(c.trim().replace('_', '-')) ?? ''; } catch { return ''; } };
  let ix: ExtEntry[] = []; let q = ''; let fInst = false; let fUpd = false; let fLang = ''; let shownN = BATCH; let changed = false;
  const build = () => { ix = buildExtIndex(repos, installedVersions(), langName, langLabel, newer); };
  build();
  const input = h('input', { type: 'search', class: 'src-search ext-search-field', placeholder: t('extSearchPlaceholder'), 'aria-label': t('extSearchLabel'), dir: 'auto', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search', 'data-own-clear': '1' }) as HTMLInputElement;
  const clear = iconButton('close', t('extSearchClear'), () => { input.value = ''; q = ''; fInst = false; fUpd = false; fLang = ''; run(); input.focus(); });
  const chips = h('div', { class: 'folder-chips ext-filters' });
  const count = h('small', { class: 'hint ext-found', 'aria-live': 'polite' });
  const list = h('div', { class: 'ext-hits' });
  const box = h('div', { class: 'ext-search' }, h('div', { class: 'src-search-row' }, input, clear), chips, count, list);
  let io: IntersectionObserver | null = null;
  const active = () => !!q.trim() || fInst || fUpd || !!fLang;
  const stateText: Record<ExtState, string> = { installed: t('extStateInstalled'), update: t('extStateUpdate'), not: t('extStateNot'), cannot: t('extStateCannot') };
  const settle = () => { changed = true; build(); draw(); };
  const hitRow = (e: ExtEntry): HTMLElement => {
    const i = e.item; const r = repos.find((x) => x.key === e.repoKey)!; const [c1, c2] = coverColors(i.name);
    const ic = h('span', { class: 'ext-icon', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, i.icon ? h('img', { src: i.icon, alt: '', loading: 'lazy', onerror: (ev: Event) => (ev.target as HTMLElement).remove() }) : icon('puzzle'));
    const row = h('div', { class: `ext-hit ${e.state}`, 'data-state': e.state }, ic,
      h('span', { class: 'ext-text grow' }, h('b', { dir: 'auto' }, i.name), h('small', null, `${iso(e.lang)} · ${iso(i.version)}${i.nsfw ? ' · 18+' : ''} · ${t('extFromRepo', { repo: e.repoName })}`), h('small', { class: 'ext-state' }, stateText[e.state])));
    const act = (label: string, ic2: IconName, cls: string, go: (b: HTMLButtonElement) => Promise<void> | void) => { const b = h('button', { type: 'button', class: `btn small ${cls}` }, icon(ic2), label) as HTMLButtonElement; b.addEventListener('click', () => void go(b)); return b; };
    if (e.state === 'not') row.append(act(t('add'), 'plus', 'primary', async (b) => { b.disabled = true; b.replaceChildren(h('span', { class: 'spinner small' })); try { await installExtension(r, i); toast(t('extAdded', { name: `⁨${i.name}⁩` }), 'info', 3000); settle(); } catch (er) { b.disabled = false; b.replaceChildren(icon('plus'), t('add')); toast(describe(er), 'error'); } }));
    else if (e.state === 'update') row.append(act(t('update'), 'download', 'primary', async (b) => { b.disabled = true; b.replaceChildren(h('span', { class: 'spinner small' })); try { await pluginCode(r, i, true); forgetHandle(sourceIdOf(r, i)); toast(t('extUpdated', { name: i.name })); settle(); } catch (er) { b.disabled = false; b.replaceChildren(icon('download'), t('update')); toast(describe(er), 'error'); } }));
    else if (e.state === 'installed') row.append(act(t('open'), 'play', 'tonal', () => navigate(path(sourceIdOf(r, i)))));
    if (e.state === 'installed' || e.state === 'update') row.append(iconButton('more', t('more'), () => extMenu(r, i, settle)));
    if (e.state === 'cannot') { row.classList.add('off'); row.title = extNote(i); row.addEventListener('click', () => toast(extNote(i), 'info', 3200)); }
    return row;
  };
  const drawChips = () => {
    chips.replaceChildren();
    const chip = (label: string, on: boolean, go: () => void, id: string) => h('button', { type: 'button', class: 'chip' + (on ? ' on' : ''), 'aria-pressed': String(on), 'data-chip': id, onclick: go }, h('span', null, label));
    if (ix.some((e) => e.state === 'installed' || e.state === 'update')) chips.append(chip(t('extFilterInstalled'), fInst, () => { fInst = !fInst; run(); }, 'installed'));
    if (ix.some((e) => e.state === 'update')) chips.append(chip(t('extFilterUpdates'), fUpd, () => { fUpd = !fUpd; run(); }, 'updates'));
    const langs = new Map<string, number>(); for (const e of ix) langs.set(e.lang, (langs.get(e.lang) ?? 0) + 1);
    if (langs.size > 1) for (const [l, n] of [...langs.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) chips.append(chip(`${l} ${localDigits(n)}`, fLang === l, () => { fLang = fLang === l ? '' : l; run(); }, `lang:${l}`));
    chips.hidden = !chips.childElementCount;
  };
  const draw = () => {
    io?.disconnect(); io = null;
    const on = active();
    tree.hidden = on; list.hidden = !on; count.hidden = !on; clear.hidden = !on && !input.value;
    drawChips();
    list.replaceChildren();
    if (!on) { if (changed) { changed = false; redraw(); } return; }
    const res = searchExts(ix, q, { installed: fInst, updates: fUpd, lang: fLang });
    count.textContent = t('extFoundN', { n: localDigits(res.length) });
    if (!res.length) { list.append(h('div', { class: 'empty small' }, h('p', null, t('extSearchNone')))); return; }
    let n = 0;
    const more = h('button', { type: 'button', class: 'btn tonal small ext-more' }, t('showMore')) as HTMLButtonElement;
    const next = () => {
      const to = Math.min(res.length, Math.max(shownN, n + BATCH)); const frag = document.createDocumentFragment();
      for (; n < to; n++) frag.append(hitRow(res[n]));
      more.before(frag); shownN = n; more.hidden = n >= res.length; if (more.hidden) { io?.disconnect(); io = null; }
    };
    more.addEventListener('click', next); list.append(more); next();
    if (!more.hidden && typeof IntersectionObserver !== 'undefined') { io = new IntersectionObserver((es) => { if (es.some((x) => x.isIntersecting) && box.isConnected) next(); }, { rootMargin: '200px' }); io.observe(more); }
  };
  const run = () => { shownN = BATCH; draw(); };
  input.addEventListener('input', debounce(() => { q = input.value; run(); }, 120));
  input.addEventListener('input', () => { clear.hidden = !input.value && !active(); });
  input.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (input.value || active())) { e.preventDefault(); e.stopPropagation(); clear.click(); } });
  draw();
  return box;
}
function extCard(r: Repo, i: ExtItem, redraw?: () => void): HTMLElement {
  const [c1, c2] = coverColors(i.name);
  const ic = h('span', { class: 'ext-icon', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, i.icon ? h('img', { src: i.icon, alt: '', loading: 'lazy', onerror: (e: Event) => (e.target as HTMLElement).remove() }) : icon('puzzle'));
  const note = extNote(i);
  const card = h('button', { type: 'button', class: 'ext-card' + (i.runnable ? '' : ' off'), title: note || i.site, onclick: () => { if (i.runnable) navigate(path(sourceIdOf(r, i))); else toast(note, 'info', 3200); } },
    ic, h('span', { class: 'ext-text' }, h('b', { dir: 'auto' }, i.name), h('small', null, `${langLabel(i.lang)} · ${i.version}${i.nsfw ? ' · 18+' : ''}`)),
    i.runnable ? h('span', { class: 'ext-dot', hidden: true }) : null);
  if (i.runnable) void cachedVersion(r, i).then((v) => { if (v && v !== i.version) { const d = card.querySelector('.ext-dot') as HTMLElement; d.hidden = false; d.title = t('extUpdateAvailable', { v: i.version }); } });
  // Held: the extension's own menu — its site, an update when there is one, its removal.
  if (redraw) onHoldOrContext(card, () => extMenu(r, i, redraw));
  return card;
}
function repoMenu(r: Repo, redraw: () => void): void {
  const sh = openSheet(r.name, t('close'));
  sh.body.append(h('p', { class: 'hint', dir: 'ltr' }, r.url));
  sh.body.append(h('div', { class: 'actions-row' }, h('button', { type: 'button', class: 'btn tonal', onclick: async () => { sh.close(); try { const { updated } = await refreshRepo(r.key); toast(updated.length ? t('repoRefreshedUpdates', { n: localDigits(updated.length) }) : t('repoRefreshed')); } catch (e) { toast(describe(e), 'error'); } redraw(); } }, icon('refresh'), t('repoRefresh'))));
  const name = h('input', { type: 'text', value: r.name, dir: 'auto' }) as HTMLInputElement;
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('repoName')), name));
  sh.actions.append(
    h('button', { type: 'button', class: 'btn danger', onclick: async () => { if (!await confirmSheet({ title: t('removeRepo'), lines: [t('removeRepoConfirm', { name: r.name })], ok: t('removeRepo') })) return; await removeRepo(r.key); sh.close(); redraw(); toast(t('repoRemoved')); } }, icon('trash'), t('removeRepo')),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => { const n = name.value.trim(); if (n && n !== r.name) await renameRepo(r.key, n); sh.close(); redraw(); } }, icon('check'), t('done')));
}
/** The "+" sheet: an address — a repository's (read as an index of whichever app it comes from), one
 *  extension's own code, or a folder of books. */
function addRepoSheet(after: () => void, kind: 'repo' | 'ext' | 'folder' = 'repo'): void {
  const sh = openSheet(t('addRepo'), t('close'));
  const addr = h('input', { type: 'url', placeholder: 'https://github.com/…', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr' }) as HTMLInputElement;
  const status = h('p', { class: 'hint' }, t('addRepoHint'));
  let which = kind;
  const kinds = h('div', { class: 'segmented add-kinds' });
  const drawKinds = () => {
    kinds.replaceChildren(...(['repo', 'ext', 'folder'] as const).map((k) => h('button', { type: 'button', 'aria-pressed': String(k === which), onclick: () => { which = k; drawKinds(); } }, t(k === 'repo' ? 'addRepoKind' : k === 'ext' ? 'addExtKind' : 'addFolderKind'))));
    status.textContent = t(which === 'ext' ? 'addExtHint' : which === 'folder' ? 'addFolderHint' : 'addRepoHint');
    addr.placeholder = which === 'ext' ? 'https://raw.githubusercontent.com/…/plugin.js' : which === 'folder' ? 'https://example.com/books/' : 'https://github.com/…';
  };
  drawKinds();
  sh.body.append(kinds, h('label', { class: 'field' }, h('span', null, t('repoUrl')), addr), status, h('p', { class: 'hint' }, t('reposSupported')));
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const given = addr.value.trim(); if (!given) { addr.focus(); return; }
    go.disabled = true; status.textContent = t('readingRepo');
    try {
      if (which === 'ext') {
        const { repo, item, added } = await addExtensionByLink(given);
        if (!added) { status.textContent = t('repoAlreadyAdded', { name: `⁨${repo.name}⁩` }); go.disabled = false; return; }
        sh.close(); after(); toast(t('extAdded', { name: `⁨${item.name}⁩` }), 'info', 4000);
        return;
      }
      const { repo, added } = await addRepo(given);
      if (!added) { status.textContent = t('repoAlreadyAdded', { name: `⁨${repo.name}⁩` }); toast(t('repoAlreadyAdded', { name: `⁨${repo.name}⁩` })); go.disabled = false; return; }
      sh.close(); after();
      const runnable = repo.items.filter((i) => i.runnable).length;
      // (The name kept whole inside a sentence of the other direction.)
      const name = `⁨${repo.name}⁩`;
      toast(repo.kind === 'folder' || repo.kind === 'site' ? t('folderAdded', { name }) : runnable ? t('repoAdded', { name, n: localDigits(runnable) }) : t('repoAddedNotRunnable', { name, app: KIND_APP[repo.kind] }), 'info', 4000);
      // (A repository just added: its list opens, to pick the extensions wanted from it.)
      if (repo.kind !== 'folder' && repo.kind !== 'site' && runnable) extensionPicker(repo, after);
    } catch (e) {
      const err = e as SourceError;
      const at = err instanceof SourceError ? /^noIndexAt:(\d+):(.*):(https?:.*)$/.exec(err.message) : null;
      status.textContent = at ? t('repoNoIndexAt', { status: at[1], title: at[2] ? t('repoNoIndexTitle', { title: at[2] }) : '' }) : err instanceof SourceError && err.kind === 'parse' ? (err.message === 'badRepoUrl' ? t('repoBadUrl') : err.message === 'noIndex' ? t('repoNoIndex') : err.message === 'notExtension' ? t('notExtension') : describe(e)) : err instanceof SourceError && (/^HTTP \d+$/.test(err.message) || /time ?out|timed out/i.test(err.message)) ? repoErrorText(repoFailure(e)) : describe(e);
      // (A site whose check wants a person: passed from here, then the address is read again.)
      if (err instanceof SourceError && err.kind === 'cloudflare' && /^https?:\/\//i.test(given) && !sh.body.querySelector('.check-btn')) {
        status.after(h('button', { type: 'button', class: 'btn tonal check-btn', onclick: (ev: Event) => { (ev.currentTarget as HTMLElement).remove(); void passChallenge(given).then(() => go.click()); } }, icon('globe'), t('passCheck')));
      }
      go.disabled = false;
    }
  } }, icon('check'), t('addRepo'));
  sh.actions.append(go);
  addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
  setTimeout(() => addr.focus(), 60);
}

/* ---------- the bell ---------- */
function updatesSheet(after: () => void): void {
  const sh = openSheet(t('srcWhatsNew'), t('close'));
  sh.el.classList.add('updates-sheet');
  const body = sh.body;
  const ago = timeAgo;
  const draw = async () => {
    body.replaceChildren();
    const rep = await lastReport();
    const novels = (await db.allBooks()).filter((b) => b.format === 'webnovel' && (b.remote?.newChapters ?? 0) > 0).sort((a, b) => (b.remote?.checkedAt ?? 0) - (a.remote?.checkedAt ?? 0));
    const vols = await folderNews().catch(() => []);
    const exts = (rep?.extensions ?? []).filter((u) => !u.done);
    const when = Number(localStorage.getItem('kr.sources.checkedAt') ?? 0);
    // The state of the checks, and the way to check now.
    const bar = h('span'); const track = h('div', { class: 'progress-bar', hidden: !isChecking() }, bar);
    const line = h('small', null, checkedLine(when));
    const every = checkEvery();
    const next = h('small', { class: 'upd-next' }, every ? t('srcNextCheck', { when: isTime(when) ? ago(when + every * 3600000) : t('soon') }) : t('srcChecksOff'));
    const btn = h('button', { type: 'button', class: 'btn tonal', disabled: isChecking() }, icon('refresh'), t('srcCheckOthers')) as HTMLButtonElement;
    btn.addEventListener('click', async () => {
      btn.disabled = true; track.hidden = false;
      void askNotifyPermission().catch(() => false);
      try { const r = await checkAll({ quiet: false, notify: false, force: true, onProgress: (d, tot, title) => { bar.style.width = `${tot ? (d / tot) * 100 : 100}%`; line.textContent = t('checkingBook', { title }); } }); toast(r.chapters.length || r.extensions.length || r.volumes?.length ? t('checkFound') : t('checkNothing')); }
      catch (e) { toast(describe(e), 'error'); }
      finally { track.hidden = true; void draw(); after(); }
    });
    const followed = h('small', { class: 'upd-followed' }); void followedWorks().then((f) => { followed.textContent = t('srcFollowedLine', { n: localDigits(f.total) }); });
    body.append(h('div', { class: 'source-row upd-state' }, icon('bell'), h('span', { class: 'grow' }, line, next, followed, track), btn));
    const dismiss = (fn: () => Promise<void>) => iconButton('check', t('markSeen'), async () => { await fn(); void draw(); after(); });
    // New chapters, a row per novel: a tap reads them, the tick marks them seen.
    if (novels.length) {
      body.append(h('div', { class: 'list-head' }, h('h3', { class: 'section-title' }, t('newChapters')),
        h('button', { type: 'button', class: 'btn small text', onclick: async () => { for (const b of novels) await dismissChapters(b.id); void draw(); after(); } }, t('markAllSeen'))));
      const list = h('ul', { class: 'plain-list upd-list' });
      for (const b of novels) {
        const url = coverUrl(b);
        list.append(h('li', { class: 'upd-row' }, h('button', { type: 'button', class: 'upd-open', onclick: () => { sh.close(); navigate(`/read/${b.id}`); } },
          url ? h('img', { class: 'upd-cover', src: url, alt: '' }) : h('span', { class: 'upd-cover gen' }, icon('books')),
          h('span', { class: 'catalog-name' }, h('b', { dir: 'auto' }, b.title), h('small', null, countChapters(b.remote!.newChapters!), isTime(b.remote?.checkedAt) ? ` · ${ago(b.remote!.checkedAt!)}` : '')),
          h('span', { class: 'badge new' }, signed(b.remote!.newChapters!))), dismiss(() => dismissChapters(b.id))));
      }
      body.append(list);
    }
    // New volumes of the series followed in the web folders: a row per series, opening its page.
    if (vols.length) {
      body.append(h('div', { class: 'list-head' }, h('h3', { class: 'section-title' }, t('notifyTitleVolumes')),
        h('button', { type: 'button', class: 'btn small text', onclick: async () => { for (const v of vols) await dismissVolumes(v.repoKey, v.series); void draw(); after(); } }, t('markAllSeen'))));
      const list = h('ul', { class: 'plain-list upd-list' });
      for (const v of vols) list.append(h('li', { class: 'upd-row' }, h('button', { type: 'button', class: 'upd-open', onclick: () => { sh.close(); navigate(path(`dir:${v.repoKey}`, { shelf: v.series })); } }, h('span', { class: 'upd-cover gen' }, icon('books')),
        h('span', { class: 'catalog-name' }, h('b', { dir: 'auto' }, v.name), h('small', null, `${iso(v.repoName)} · ${countVolumes(v.n)}${isTime(v.at) ? ` · ${ago(v.at)}` : ''}`)), h('span', { class: 'badge new' }, signed(v.n))), dismiss(() => dismissVolumes(v.repoKey, v.series))));
      body.append(list);
    }
    // Extensions with a newer version: each updated with a tap, or all at once.
    if (exts.length) {
      const list = h('ul', { class: 'plain-list upd-list' });
      const updateOne = async (u: (typeof exts)[number]) => { const repo = (await listRepos()).find((r) => r.key === u.repoKey); const item = repo?.items.find((i) => i.id === u.pluginId); if (!repo || !item) throw new Error(t('extGone')); await pluginCode(repo, item, true); forgetHandle(sourceIdOf(repo, item)); u.done = true; };
      const all = h('button', { type: 'button', class: 'btn small text' }, t('updateAll')) as HTMLButtonElement;
      all.addEventListener('click', async () => { all.disabled = true; let n = 0; for (const u of exts) { try { await updateOne(u); n++; } catch { /* told in its row */ } } toast(t('extUpdatedN', { n: localDigits(n) })); void draw(); after(); });
      body.append(h('div', { class: 'list-head' }, h('h3', { class: 'section-title' }, t('extensionUpdates')), exts.length > 1 ? all : null));
      for (const u of exts) {
        const row = h('li', { class: 'upd-row' });
        const upd = h('button', { type: 'button', class: 'btn small primary' }, icon('download'), t('update')) as HTMLButtonElement;
        upd.addEventListener('click', async () => { upd.disabled = true; try { await updateOne(u); row.remove(); toast(t('extUpdated', { name: u.name })); after(); } catch (e) { upd.disabled = false; toast(describe(e), 'error'); } });
        row.append(h('span', { class: 'catalog-name grow' }, h('b', { dir: 'auto' }, u.name), h('small', null, `\u2068${u.repoName}\u2069 · ${fromTo(u.from, u.to)}`)), upd);
        list.append(row);
      }
      body.append(list);
    }
    const autoDone = (rep?.extensions ?? []).filter((u) => u.done);
    if (autoDone.length) body.append(h('p', { class: 'hint' }, icon('check'), ' ', t('extUpdatedAutoN', { n: localDigits(autoDone.length), names: autoDone.slice(0, 3).map((u) => u.name).join(listSep()) })));
    // What could not be checked: each with its reason, asked again on its own.
    if (rep?.failed.length) {
      body.append(h('h3', { class: 'section-title warn' }, t('checkFailedTitle')));
      const list = h('ul', { class: 'plain-list upd-list' });
      rep.failed.forEach((f, i) => {
        const again = h('button', { type: 'button', class: 'btn small tonal' }, icon('refresh'), t('retry')) as HTMLButtonElement;
        again.addEventListener('click', async () => { again.disabled = true; try { const n = await retryFailed(i); toast(n ? t('checkFound') : t('checkNothing')); } catch (e) { toast(describe(e), 'error'); } void draw(); after(); });
        list.append(h('li', { class: 'upd-row' }, h('span', { class: 'catalog-name grow' }, h('b', { dir: 'auto' }, f.title), h('small', { class: 'warn', dir: 'auto' }, describe(new Error(f.error)))), again));
      });
      body.append(list);
    }
    if (!novels.length && !exts.length && !vols.length && !rep?.failed.length) body.append(h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('check')), h('p', null, t('nothingNew'))));
    // How the checks go: folded under «Settings», the same switches as everywhere.
    const opts = h('details', { class: 'fold upd-settings' }, h('summary', null, icon('settings'), t('settings')));
    opts.append(h('div', { class: 'field' }, h('span', null, t('checkEvery')), pickButton(t('checkEvery'), [0, 1, 3, 6, 12, 24].map((n): [string, string] => [String(n), n ? (n === 24 ? t('everyDay') : n === 1 ? t('everyHour') : t('everyHours', { n: countHours(n) })) : t('neverAuto')]), String(every), (v) => { setCheckEvery(Number(v)); if (Number(v)) void askNotifyPermission().catch(() => false); void draw(); }, t('close'))));
    const sw = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'switch-row' }, h('span', null, label), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
    const pref = updatePrefs();
    opts.append(
      sw(t('extAutoUpdate'), localStorage.getItem('kr.ext.autoUpdate') !== 'off', (v) => localStorage.setItem('kr.ext.autoUpdate', v ? 'on' : 'off')),
      sw(t('updWifiOnly'), pref.wifiOnly, (v) => setUpdatePref('wifiOnly', v)),
      sw(t('updOnlyOngoing'), pref.onlyOngoing, (v) => setUpdatePref('onlyOngoing', v)),
      sw(t('updAutoFetch'), pref.autoFetch, (v) => setUpdatePref('autoFetch', v)),
      sw(t('updSmart'), pref.smart, (v) => setUpdatePref('smart', v)),
      sw(t('updSkipUnread'), pref.skipUnread, (v) => setUpdatePref('skipUnread', v)),
      sw(t('updSkipNotStarted'), pref.skipNotStarted, (v) => setUpdatePref('skipNotStarted', v)),
      h('p', { class: 'hint' }, t('updRulesHint')));
    body.append(opts);
  };
  void draw();
}

/* ---------- a web folder: covers, a series, its volumes ---------- */
/** The library's books fetched from a source, by the id of the item each came from. */
async function fromSource(srcId: string): Promise<Map<string, string>> {
  const m = new Map<string, string>();
  for (const b of await db.allBooks()) if (b.remote?.source === srcId && b.remote.id) m.set(b.remote.id, b.id);
  return m;
}
/** Where a fetched volume goes: no folder made for it (the series shows as one entry in the library); the
 *  reader's tags asked for once per series when the library has any (as Mihon asks for a category), and
 *  remembered for the session — or never, when the reader said so. */
type Placement = { tags?: string[]; deviceOnly?: boolean };
const placements = new Map<string, Placement>();
async function askPlacement(seriesKey: string, seriesName: string): Promise<Placement> {
  const had = placements.get(seriesKey); if (had) return had;
  if (localStorage.getItem('kr.addTagsAsk') === 'off') return {};
  const defs = (await db.getMeta<TagDef[]>('tags')) ?? [];
  const names = [...new Set([...defs.map((d) => d.name), ...(await db.allBooks()).flatMap((b) => b.tags ?? [])])].filter((n) => n !== FAV_TAG && n !== TOREAD_TAG);
  return new Promise<Placement>((resolve) => {
    const sh = openSheet(t('addToTags', { name: `\u2068${seriesName}\u2069` }), t('close'));
    const chosen = new Set<string>();
    const chips = h('div', { class: 'folder-chips tag-pick' });
    for (const n of names) chips.append(h('button', { type: 'button', class: 'chip tag', 'aria-pressed': 'false', onclick: (e: Event) => { const c = e.currentTarget as HTMLElement; if (chosen.has(n)) chosen.delete(n); else chosen.add(n); c.classList.toggle('on', chosen.has(n)); c.setAttribute('aria-pressed', String(chosen.has(n))); } }, icon('tag'), h('span', { dir: 'auto' }, n)));
    const never = h('input', { type: 'checkbox' }) as HTMLInputElement;
    sh.body.append(h('p', { class: 'hint' }, t(names.length ? 'addToTagsHint' : 'addToLibraryHint')), chips, h('label', { class: 'switch-row' }, h('span', null, t('addToTagsNever')), never));
    let settled = false;
    const finish = (p: Placement) => { if (settled) return; settled = true; if (never.checked) localStorage.setItem('kr.addTagsAsk', 'off'); placements.set(seriesKey, p); resolve(p); };
    // (Three ways: into the library with the tags ticked, into the library plain, or to the device alone —
    // the file saved to Download and the library left as it is.)
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', title: t('deviceOnlyHint'), onclick: () => { finish({ deviceOnly: true }); sh.close(); } }, icon('download'), t('deviceOnly')));
    if (names.length) sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { finish({}); sh.close(); } }, t('noTag')));
    sh.actions.append(
      h('button', { type: 'button', class: 'btn primary', onclick: () => { finish({ tags: [...chosen] }); sh.close(); } }, icon('check'), names.length ? t('done') : t('addToLibraryBtn')));
    void import('../ui/pdftools').then((m) => m.onSheetClosed(sh.el, () => finish({})));
  });
}
/** One file of a folder into the library, remembered as coming from there (so its row says "Open" after) and
 *  as a volume of its series. */
async function fetchVolume(src: Source, id: string, title: string, file: SourceFile, onProgress: (p: { pct: number; got: number; total: number; speed?: number }) => void, series?: Book['series'], tags?: string[], deviceOnly = false): Promise<Book> {
  // A plain file: the platform's downloader — it goes on when this page is left or the phone is locked, with
  // its speed shown, and the book lands in the library whatever is open then.
  const info = src.downloadInfo?.(file);
  if (info) {
    const { startDownload, onDownloads, downloadOf } = await import('../downloads');
    const off = onDownloads(() => { const d = downloadOf(src.id, id, info.url); if (d && d.state === 'running') onProgress({ pct: d.pct, got: d.got, total: d.total, speed: d.speed }); });
    try { return await startDownload({ url: info.url, headers: info.headers, name: file.name ?? `${title}.${file.ext}`, mime: file.mime, size: file.size, title, then: { srcId: src.id, itemId: id, title, series, tags, deviceOnly } }); }
    finally { off(); }
  }
  const got = await src.fetchFile!({ id, title, tags: [], files: [file] }, file, onProgress);
  if (deviceOnly) { const { downloadBlob } = await import('../ui/share'); downloadBlob(got, got.name); throw new Error('deviceOnly'); }
  const added = await importFiles([got]);
  if (!added.length) throw new Error(t('convertFailed'));
  await db.updateBook(added[0].id, (b) => { b.remote = { source: src.id, id }; if (series) b.series = series; if (tags?.length) b.tags = [...new Set([...(b.tags ?? []), ...tags])]; });
  return added[0];
}
/** A file's contents as a short list — the first entries, the rest behind a button. */
function tocBlock(toc: { label: string; depth: number }[], first = 4): HTMLElement {
  const box = h('div', { class: 'vol-toc' });
  const list = h('ol', { class: 'vol-toc-list' });
  const draw = (all: boolean) => {
    list.replaceChildren(...toc.slice(0, all ? toc.length : first).map((e) => h('li', { dir: 'auto', style: { paddingInlineStart: `${Math.min(e.depth, 4) * 14}px` } }, e.label)));
  };
  draw(false);
  box.append(h('b', { class: 'vol-toc-head' }, `${t('contents')} · ${localDigits(toc.length, 'prose')}`), list);
  if (toc.length > first) {
    let all = false;
    const more = h('button', { type: 'button', class: 'btn small text vol-toc-more' }, t('showAllN', { n: localDigits(toc.length, 'prose') })) as HTMLButtonElement;
    more.addEventListener('click', () => { all = !all; draw(all); more.textContent = all ? t('showLess') : t('showAllN', { n: localDigits(toc.length, 'prose') }); });
    box.append(more);
  }
  return box;
}
type Observe = (el: Element, fn: () => Promise<void>) => void;
const HEAD = '\u0000head';
/** A volume: its cover and contents (read from the file as the row comes near), its size, its button —
 *  "Download", the progress, then "Open" once it is in the library. */
/** A hit inside a book's text (the Shamela search, as the site shows it): the book and its author, the page, the
 *  passage with the matched words lit, «show more» bringing the paragraph itself from the page; a tap opens the page. */
function hitRow(src: Source, b: SourceBook, q: string): HTMLElement {
  const snippet = h('p', { class: 'hit-snippet', dir: 'auto' }); fillMarked(snippet, b.snippet ?? b.description ?? '');
  const more = h('button', { type: 'button', class: 'btn text small hit-more', onclick: async (e: Event) => {
    e.stopPropagation(); more.disabled = true; more.textContent = '…';
    try { const [bookId, page] = b.id.split('#'); const { hitExcerpt } = await import('../sources/shamela'); fillMarked(snippet, await hitExcerpt(Number(bookId), Number(page), q)); snippet.classList.add('open'); more.remove(); }
    catch { more.disabled = false; more.textContent = t('showMore'); }
  } }, t('showMore'));
  const el = h('div', { class: 'hit-row', role: 'button', tabindex: '0', onclick: () => navigate(bookPath(src.id, b.id)), onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter') navigate(bookPath(src.id, b.id)); } },
    h('div', { class: 'hit-head' }, h('span', { class: 'hit-title', dir: 'auto' }, b.title), b.badge ? h('span', { class: 'src-chip' }, b.badge) : null),
    b.author ? h('span', { class: 'hit-author', dir: 'auto' }, b.author) : null,
    snippet, more);
  return el;
}
/** `html` holding only text and <mark>: put into `el` as text with the marks as highlighted spans (nothing else is let through). */
function fillMarked(el: HTMLElement, html: string): void {
  el.replaceChildren();
  const parts = html.split(/(<\/?mark>)/); let lit = false;
  for (const part of parts) { if (part === '<mark>') { lit = true; continue; } if (part === '</mark>') { lit = false; continue; } const text = part.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' '); if (!text) continue; el.append(lit ? h('mark', { class: 'hit-mark' }, text) : text); }
}
function volumeRow(src: Source, b: SourceBook, lib: Map<string, string>, observe: Observe, rows: Map<string, (bookId: string) => void>): HTMLElement {
  // The editions of the volume (the row's own first): the one in the library shown if there is one.
  const alts = b.alts?.length ? b.alts : [{ label: '', id: b.id, file: b.file! }];
  let cur = alts.find((a) => lib.has(a.id)) ?? alts[0];
  const [c1, c2] = coverColors(b.title);
  const kind = h('span', { class: 'vol-kind' }, b.badge ?? cur.file.label);
  const coverTitle = h('span', { class: 'vol-cover-title', dir: 'auto' }, b.title);
  const cover = h('button', { type: 'button', class: 'vol-cover', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` }, 'aria-label': b.title, onclick: () => navigate(bookPath(src.id, cur.id)) }, coverTitle, kind);
  const sub = h('small', { class: 'vol-sub', dir: 'auto' });
  const extra = h('small', { class: 'vol-meta', dir: 'auto', hidden: true });
  const tocSlot = h('div');
  const actions = h('div', { class: 'vol-actions' });
  const chips = alts.length > 1 ? h('div', { class: 'vol-editions', role: 'tablist' }) : null;
  const openBtn = (bookId: string) => h('button', { type: 'button', class: 'btn primary small', onclick: () => navigate(`/read/${bookId}`) }, icon('play'), t('open'));
  const download = () => {
    const a = cur;
    const dl = h('button', { type: 'button', class: 'btn tonal small' }, icon('download'), h('span', null, t('download'))) as HTMLButtonElement;
    const show = (p: { pct: number; got: number; total: number; speed?: number }) => dl.replaceChildren(icon('download'), h('span', null, p.total ? `${formatPercent(p.pct)}${p.speed ? ` · ${t('perSecond', { n: formatBytes(p.speed) })}` : ''}` : p.got ? formatBytes(p.got) : '…'));
    const go = async () => {
      dl.disabled = true;
      try {
        const place = b.group ? await askPlacement(`${src.id}|${b.group}`, b.group) : {};
        const book = await fetchVolume(src, a.id, b.title, a.file, show, b.group ? { name: b.group, index: b.volume, source: src.id, shelf: b.shelf } : undefined, place.tags, place.deviceOnly);
        lib.set(a.id, book.id); if (cur === a) draw(); rows.get(HEAD)?.(''); toast(t('addedToLibrary'));
      } catch (e) { dl.disabled = false; dl.replaceChildren(icon('download'), h('span', null, t('download'))); if (!/^(cancelled|deviceOnly)$/.test((e as Error)?.message ?? '')) toast(describe(e), 'error'); }
    };
    dl.addEventListener('click', go);
    // (A download of this volume under way from before — the page was left and come back to: followed.)
    void import('../downloads').then(({ downloadOf }) => { const d = downloadOf(src.id, a.id); if (d?.state === 'running') { show(d); void go(); } });
    return dl;
  };
  // (Whoever fetches one of its editions — the series' button — tells the row.)
  for (const a of alts) rows.set(a.id, (bookId) => { lib.set(a.id, bookId); if (cur === a) draw(); });
  let token = 0;
  const draw = () => {
    const f = cur.file;
    sub.textContent = [b.author && iso(b.author), !chips && b.description ? iso(b.description) : '', f.size !== undefined ? formatBytes(f.size) : '', (b.year ?? '').replace(/[ T]\d{1,2}:\d{2}.*$/, '')].filter(Boolean).join(' · ');
    const have = lib.get(cur.id);
    actions.replaceChildren(have ? openBtn(have) : download());
    if (chips) chips.querySelectorAll('.chip').forEach((c, i) => { c.classList.toggle('on', alts[i] === cur); c.setAttribute('aria-selected', String(alts[i] === cur)); if (lib.has(alts[i].id)) c.classList.add('have'); });
  };
  if (chips) alts.forEach((a) => chips.append(h('button', { type: 'button', class: 'chip small', role: 'tab', onclick: () => { if (cur === a) return; cur = a; draw(); look(); } }, a.label)));
  const row = h('article', { class: 'vol-row' }, cover,
    h('div', { class: 'vol-text' }, copyOnHold(h('b', { class: 'vol-title', dir: 'auto' }, b.title)), sub, chips, extra, actions, tocSlot));
  // (Held: the quick way in — into the library with tags, or to the device.)
  onHoldOrContext(cover, () => void quickAdd(src, { ...b, file: cur.file, id: cur.id }, lib, null, rows, cover));
  draw();
  const fill = (p: { cover?: string; title?: string; author?: string; toc?: { label: string; depth: number }[] }, mine: number) => {
    if (mine !== token) return;
    cover.classList.toggle('has-img', !!p.cover);
    cover.replaceChildren(...(p.cover ? [h('img', { src: p.cover, alt: '' })] : [coverTitle]), kind);
    const line = [p.title && p.title.toLowerCase() !== b.title.toLowerCase() ? p.title : '', p.author].filter(Boolean).join(' — ');
    extra.textContent = line; extra.hidden = !line;
    tocSlot.replaceChildren(...(p.toc?.length ? [tocBlock(p.toc)] : []));
  };
  // Cover and contents of the edition shown — at once when read before in this session (a page come back to
  // keeps its height and its place), else as the row comes near. A PDF (or another format) shows the cover
  // and contents of the volume's EPUB when it has one: a cover picture of its own, not a page drawn.
  const epub = alts.find((a) => a.file.ext === 'epub')?.file ?? (b.coverFile?.ext === 'epub' ? b.coverFile : undefined);
  const look = () => {
    const mine = ++token; const shown: SourceBook = { ...b, id: cur.id, file: cur.file.ext === 'epub' || !epub ? cur.file : epub };
    const now = src.peekNow?.(shown);
    if (now) fill(now, mine);
    else if (src.peek) observe(row, async () => { cover.classList.add('loading'); try { const p = await src.peek!(shown).catch(() => null); if (p) fill(p, mine); } finally { cover.classList.remove('loading'); } });
  };
  look();
  return row;
}
/** The head of a folder of volumes: the first volume's cover, the name, how many and how big, and a button
 *  to fetch them all — into a folder of the library named after the series, skipping those already there. */
/** Indexes being made: one per source, carried on when its page is left and shown again when it comes back. */
interface IndexRun { text: string; done: Promise<void>; on?: (text: string) => void; end?: (ok: boolean, e?: unknown, changed?: boolean) => void }
const indexRuns = new Map<string, IndexRun>();
const autoTried = new Set<string>();
/** Series being fetched whole: one run per series however often its page is opened meanwhile. */
const seriesRuns = new Map<string, { text: string; on?: (text: string) => void; done?: () => void }>();
/** A series' genres, then its tags in their kinds (themes, cast, setting…), the best fitting first with how well
 *  they fit; the first few shown, all on a tap; the tags that give the story away only when asked. */
/** A series' tags not known yet: asked for (first in AniList's line), and put in place when they come. */
function tagsLater(src: Source, b: SourceBook): HTMLElement | null {
  if (!src.tagsFor) return null;
  const slot = h('div', { class: 'tags-block tags-wait' }, h('span', { class: 'tags-wait-dot' }), h('small', { class: 'src' }, t('tagsLoading')));
  void src.tagsFor(b).then((tg) => { if (tg && (tg.genres?.length || tg.tagList?.length)) slot.replaceWith(tagsBlock(src, { ...b, ...tg })); else slot.remove(); }).catch(() => slot.remove());
  return slot;
}
function tagsBlock(src: Source, b: SourceBook): HTMLElement {
  // (A tap shows the shelf of the series with that genre or tag — by the filter, every one of them, not a
  // search for the word in names; a source without such filters searches for it.)
  const go = (name: string, kind: 'genre' | 'tag') => {
    if (!src.filters().some((f) => f.id === kind)) { navigate(path(src.id, { q: name })); return; }
    saveFilters(src, { ...filterValues(src), genre: kind === 'genre' ? [name] : [], tag: kind === 'tag' ? [name] : [], type: [], match: 'and' });
    navigate(`${path(src.id)}?v=${Date.now().toString(36)}`);
  };
  const chip = (name: string, extra = '', kind: 'genre' | 'tag' = 'tag') => h('button', { type: 'button', class: 'src-chip genre', onclick: () => go(name, kind) }, name, extra ? h('small', null, extra) : '');
  const box = h('div', { class: 'tags-block' });
  if (b.genres?.length) box.append(h('div', { class: 'src-chips genre-chips' }, ...b.genres.map((g) => chip(g, '', 'genre'))));
  const tags = (b.tagList ?? []).filter((x) => !x.spoiler);
  const spoilers = (b.tagList ?? []).filter((x) => x.spoiler);
  if (!tags.length && !spoilers.length) return box;
  const kindOf = (c?: string) => { const k = (c ?? '').split('-')[0]; return ['Theme', 'Cast', 'Setting', 'Demographic', 'Technical', 'Sexual Content'].includes(k) ? k : 'Other'; };
  const ORDER = ['Theme', 'Cast', 'Setting', 'Demographic', 'Technical', 'Sexual Content', 'Other'];
  const pct = (r: number) => formatPercent(r);
  const all = h('div', { class: 'tag-groups', hidden: true });
  const byKind = new Map<string, typeof tags>();
  for (const x of tags) { const k = kindOf(x.category); (byKind.get(k) ?? byKind.set(k, []).get(k)!).push(x); }
  for (const k of ORDER) { const xs = byKind.get(k); if (!xs?.length) continue; all.append(h('div', { class: 'tag-group' }, h('h4', null, t(`tagCat${k}` as 'tagCatTheme')), h('div', { class: 'src-chips' }, ...xs.map((x) => chip(x.name, pct(x.rank)))))); }
  if (spoilers.length) {
    const sp = h('div', { class: 'src-chips spoilers', hidden: true }, ...spoilers.map((x) => chip(x.name, pct(x.rank))));
    const btn = h('button', { type: 'button', class: 'btn text small', onclick: () => { sp.hidden = !sp.hidden; } }, icon('eye'), t('showSpoilers', { n: localDigits(spoilers.length) }));
    all.append(h('div', { class: 'tag-group' }, btn, sp));
  }
  // (At first, the best fitting few; all of them, in their kinds, a tap away.)
  const top = h('div', { class: 'src-chips top-tags' }, ...tags.slice(0, 6).map((x) => chip(x.name)));
  const more = h('button', { type: 'button', class: 'btn text small tags-more' }, t('tagsAll', { n: localDigits(tags.length + spoilers.length) }));
  more.addEventListener('click', () => { const open = all.hidden; all.hidden = !open; top.hidden = open; more.textContent = open ? t('tagsFewer') : t('tagsAll', { n: localDigits(tags.length + spoilers.length) }); });
  box.append(top, all, more);
  return box;
}

function seriesHead(src: Source, b: SourceBook, lib: Map<string, string>, observe: Observe, rows: Map<string, (bookId: string) => void>): HTMLElement {
  const files = b.files ?? [];
  const runKey = `${src.id}|${b.id}`;
  const [c1, c2] = coverColors(b.title);
  const cover = h('div', { class: 'series-cover', style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, icon('books'));
  coverTap(cover, src, b.title, undefined, [], () => files.find((f) => f.ext === 'epub') ?? files.find((f) => f.ext === 'pdf'));
  const status = h('small', { class: 'series-status', hidden: true });
  // (A volume is in the library when any of its editions is.)
  const has = (i: number) => (b.volumeIds?.[i] ?? [`f:${files[i].id}`]).some((id) => lib.has(id));
  const missing = () => files.filter((_, i) => !has(i));
  const btn = h('button', { type: 'button', class: 'btn primary series-all' }) as HTMLButtonElement;
  const label = () => { const n = missing().length; btn.disabled = !n; btn.className = `${n ? 'btn primary' : 'btn tonal'} series-all`; btn.replaceChildren(icon(n ? 'download' : 'check'), h('span', null, n ? t('downloadAllVolumes', { n: countVolumes(n) }) : t('allInLibrary'))); };
  label();
  // (A volume fetched by its own button leaves one fewer for this one.)
  rows.set(HEAD, () => { if (!btn.disabled || !missing().length) label(); labelNext(); });
  // (A run already going — the page left and opened again — shows its progress here.)
  const attach = (run: { text: string; on?: (text: string) => void; done?: () => void }) => {
    btn.disabled = true; status.hidden = false; status.textContent = run.text;
    run.on = (text) => { status.textContent = text; };
    run.done = () => { status.hidden = true; label(); };
  };
  const going = seriesRuns.get(runKey); if (going) attach(going);
  // The next volume after the last one in the library (a reader going on with the series), a tap away.
  const next = h('button', { type: 'button', class: 'btn tonal series-next', hidden: true }) as HTMLButtonElement;
  const nextOf = () => { let last = -1; files.forEach((_, i) => { if (has(i)) last = i; }); return last >= 0 && last + 1 < files.length && !has(last + 1) ? files[last + 1] : undefined; };
  const labelNext = () => {
    const f = nextOf(); next.hidden = !f || seriesRuns.has(runKey); if (!f) return;
    const v = parseName(f.name ?? f.id);
    next.replaceChildren(icon('download'), h('span', null, t('seriesNext', { title: v.marked && v.num !== undefined ? t('volumeN', { n: localDigits(String(v.num), 'prose') }) : v.base })));
  };
  next.addEventListener('click', async () => {
    const f = nextOf(); if (!f) return;
    next.disabled = true;
    try {
      const id = `f:${f.id}`;
      const place = b.id !== 'a:' ? await askPlacement(`${src.id}|${b.title}`, b.title) : {};
      const book = await fetchVolume(src, id, (f.name ?? f.id).replace(/\.[a-z0-9]{1,5}$/i, ''), f, (p) => { next.replaceChildren(icon('download'), h('span', null, p.total ? formatPercent(p.pct) : '…')); }, b.id !== 'a:' ? { name: b.title, index: parseName(f.name ?? f.id).num, source: src.id, shelf: b.id.slice(2) } : undefined, place.tags, place.deviceOnly);
      lib.set(id, book.id); rows.get(id)?.(book.id); toast(t('addedToLibrary'));
    } catch (e) { toast(describe(e), 'error'); }
    finally { next.disabled = false; label(); labelNext(); }
  });
  labelNext();
  btn.addEventListener('click', async () => {
    const todo = missing(); if (!todo.length || seriesRuns.has(runKey)) return;
    const run: { text: string; on?: (text: string) => void; done?: () => void } = { text: '' };
    seriesRuns.set(runKey, run); attach(run);
    // (Every volume asked for at once — the downloads take three at a time, the rest wait their turn — and one
    // that fails does not stop the others: it is said at the end which did not come.)
    let done = 0; const failed: string[] = []; let lastErr: unknown;
    const pct = new Map<string, number>();
    const say = () => {
      const got = [...pct.values()].reduce((a, x) => a + x, 0) / Math.max(1, todo.length);
      run.text = `${t('fetchingVolume', { n: localDigits(Math.min(todo.length, done + failed.length + 1)), total: localDigits(todo.length) })} · ${formatPercent(Math.round(got))}${failed.length ? ` · ${t('volumesFailedN', { n: countVolumes(failed.length) })}` : ''}`;
      run.on?.(run.text);
    };
    try {
      const place = b.id !== 'a:' ? await askPlacement(`${src.id}|${b.title}`, b.title) : {};
      say();
      await Promise.all(todo.map(async (f) => {
        const id = `f:${f.id}`;
        if (lib.has(id) || has(files.indexOf(f))) { pct.set(id, 100); done++; return; }   // (fetched meanwhile, by its own button or another edition)
        const name = (f.name ?? f.id).replace(/\.[a-z0-9]{1,5}$/i, '');
        try {
          const book = await fetchVolume(src, id, name, f, (p) => { pct.set(id, p.total ? p.pct : 0); say(); }, b.id !== 'a:' ? { name: b.title, index: parseName(f.name ?? f.id).num, source: src.id, shelf: b.id.slice(2) } : undefined, place.tags, place.deviceOnly);
          lib.set(id, book.id); rows.get(id)?.(book.id); done++;
        } catch (e) {
          // (Saved to the device, as asked: done, though not in the library.)
          if ((e as Error)?.message === 'deviceOnly') done++;
          else { failed.push(name); lastErr = e; }
        }
        pct.set(id, 100); say();
      }));
      seriesRuns.delete(runKey); run.done?.();
      if (done) toast(place.deviceOnly ? t('savedToDevice', { name: countVolumes(done) }) : t('volumesAdded', { n: countVolumes(done), folder: `\u2068${b.title}\u2069` }), 'info', 4000);
      if (failed.length) { status.hidden = false; status.textContent = `${t('volumesFailed', { n: countVolumes(failed.length) })}: ${failed.join(listSep())} — ${describe(lastErr)}`; toast(t('volumesFailed', { n: countVolumes(failed.length) }), 'error', 6000); }
    } catch (e) { seriesRuns.delete(runKey); toast(describe(e), 'error'); run.done?.(); status.hidden = false; status.textContent = describe(e); }
  });
  const byline = h('p', { class: 'src-author-line', dir: 'auto', hidden: true });
  const about = h('p', { class: 'series-about clamped', dir: 'auto', hidden: true, title: t('seriesAbout') });
  about.addEventListener('click', () => about.classList.toggle('clamped'));
  const head = h('article', { class: 'series-head' }, cover,
    h('div', { class: 'series-text' },
      copyOnHold(h('h2', { dir: 'auto' }, b.title)),
      byline,
      b.author ? h('p', { class: 'src-author-line', dir: 'auto' }, b.author) : null,
      h('div', { class: 'src-chips' }, ...[b.badge, b.description, ...(b.formats ?? [])].filter(Boolean).map((x) => h('span', { class: 'src-chip' }, x!))),
      // (Its genres and every tag, arranged: a tap searches the shelf for the others like it.)
      b.genres?.length || b.tagList?.length ? tagsBlock(src, b) : tagsLater(src, b),
      h('div', { class: 'series-actions' }, next, btn, seriesRefButton(src.id, location.hash.replace(/^#/, ''), b.title, () => b.author || byline.textContent || undefined, () => cover.querySelector('img')), trackButton(src.id, async () => { for (const [, id] of lib) return id; return undefined; }, () => undefined)), status));
  // (The cover is the first volume's — its EPUB, else its PDF — the file the series' card on the shelf shows.)
  const v1 = b.coverFile ?? files.find((f) => f.ext === 'epub') ?? files.find((f) => f.ext === 'pdf');
  const v1b: SourceBook | undefined = v1 ? { id: `f:${v1.id}`, title: b.title, file: v1 } : undefined;
  // (The first volume's cover, and its publisher's blurb as the series' — folded to a few lines, a tap opens it.)
  const fill = (p: { cover?: string; description?: string; author?: string } | null | undefined) => {
    // (No cover in its first volume: AniList's, when the source has it.)
    const pic = p?.cover ?? b.cover;
    if (pic && !cover.querySelector('img')) { cover.classList.add('cover-tap'); cover.replaceChildren(h('img', { src: pic, alt: '', referrerpolicy: 'no-referrer' })); }
    if (!p) return;
    if (p.author && !byline.textContent) { byline.textContent = p.author; byline.hidden = false; }
    if (p.description && !about.textContent && !about.dataset.from) { about.textContent = p.description; about.hidden = false; }
  };
  // (The series' synopsis from AniList, when the folder is one it knows — the series' own, not one volume's
  // blurb: put in the blurb's place.)
  if (src.synopsisFor) void src.synopsisFor(b).then((text) => { if (!text) return; about.textContent = text; about.hidden = false; about.dataset.from = 'anilist'; }).catch(() => undefined);
  const now = v1b ? src.peekNow?.(v1b) : undefined;
  if (now) fill(now);
  else if (v1b && src.peek) observe(head, async () => fill(await src.peek!(v1b).catch(() => null)));
  else fill(null);
  return h('div', { class: 'series-block' }, head, about);
}

/* ---------- browsing a source ---------- */
function browseView(src: Source, q: string, shelf: string | undefined, tags: string[], hnd?: Handle): HTMLElement & { dispose?: () => void } {
  newCoverScreen();
  let filters = filterValues(src);
  const key = `${src.id}|${q}|${shelf ?? ''}|${tags.join(',')}|${JSON.stringify(filters)}`;
  const grid = h('div', { class: 'src-grid' + (src.id === 'shamela' && q && String(filters.mode) !== 'titles' ? ' hits' : '') });
  const sentinel = h('div', { class: 'src-more' });
  const status = h('div', { class: 'src-status' });
  const tagRow = h('div', { class: 'folder-chips src-tags', hidden: true });
  const shelfRow = h('div', { class: 'folder-chips src-shelves', hidden: true });
  const input = h('input', { type: 'search', class: 'src-search', placeholder: t('searchSource', { name: src.name }), value: q, dir: 'auto', 'aria-label': t('search') }) as HTMLInputElement;
  // (A search, a shelf, a tag is the same page seen otherwise: it takes the page's place in the history, so
  // the way back leaves the page instead of going through every search made on it.)
  const form = h('form', { class: 'src-search-row', onsubmit: (e: Event) => { e.preventDefault(); navigate(path(src.id, { q: input.value.trim(), shelf, tags }), true); } },
    input, h('button', { type: 'submit', class: 'icon-btn', 'aria-label': t('search') }, icon('search')));
  const titleEl = h('div', { class: 'title' }, h('span', { dir: 'auto' }, src.name));
  // (Shamela: where to look, at a tap under the search — the books' names and authors, or inside the books' texts,
  // as the site's own «البحث في الكتب».)
  const where = src.id === 'shamela' ? h('div', { class: 'segmented small shamela-where', role: 'radiogroup' }, ...([['titles', t('shamelaInTitles')], ['texts', t('shamelaInTexts')]] as [string, string][]).map(([v, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(String(filters.mode ?? 'titles') === v), onclick: () => { filters = { ...filters, mode: v }; saveFilters(src, filters); navigate(`${path(src.id, { q, shelf, tags })}${q || shelf || tags.length ? '&' : '?'}v=${Date.now().toString(36)}`, true); } }, l))) : null;
  const body = h('div', { class: 'library-body src-body' }, form, ...(where ? [where] : []), shelfRow, tagRow, status, grid, sentinel);
  const topActions = h('div', { class: 'topbar-actions' });
  // Search from the top bar wherever the page is scrolled to (as Mihon's search icon): the search row comes
  // back into view and takes the focus.
  topActions.append(iconButton('search', t('search'), () => { body.scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => { input.focus(); input.select(); }, 250); }));
  if (hnd) topActions.append(iconButton('settings', t('extSettings'), () => extSettingsSheet(hnd)));
  // (The site itself, in the app's browser: a sign-in, a check passed there carries over — as Mihon's WebView.)
  if (/^https?:\/\//i.test(src.site ?? '')) topActions.append(iconButton('globe', t('openInAppBrowser'), () => void openSite(src.site)));
  // (What went wrong with covers and files lately, for a web folder: shown on a long press of the title.)
  if (src.id.startsWith('dir:')) { let hold = 0; const show = () => { const sh = openSheet(t('coverLog'), t('close')); const pre = h('pre', { class: 'cover-log', dir: 'ltr' }, peekLog.length ? peekLog.join('\n') : t('coverLogEmpty')); sh.body.append(h('div', { class: 'sheet-actions' }, h('button', { type: 'button', class: 'btn small tonal', onclick: () => void navigator.clipboard?.writeText(peekLog.join('\n')).then(() => toast(t('copied'))) }, icon('copy'), t('copySelected'))), pre); }; titleEl.addEventListener('pointerdown', () => { hold = window.setTimeout(show, 700); }); for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) titleEl.addEventListener(ev, () => clearTimeout(hold)); }
  const filterBtn = iconButton('filter', t('filters'), () => filterSheet(src, filters, (v) => { filters = v; saveFilters(src, v); navigate(`${path(src.id, { q, shelf, tags })}${q || shelf || tags.length ? '&' : '?'}v=${Date.now().toString(36)}`, true); }));
  // (How many filters stand away from their defaults, on the icon.)
  { const defs = src.filters(); const changed = defs.filter((d) => { const v = filters[d.id]; if (v === undefined) return false; const dv = d.value; return Array.isArray(dv) ? (v as unknown[]).length > 0 : v !== dv; }).length + tags.length; if (changed) { filterBtn.append(h('span', { class: 'count' }, localDigits(changed))); filterBtn.classList.add('has-count'); } }
  topActions.append(filterBtn);
  const root = h('div', { class: 'view sources-view' },
    h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back(src.id.startsWith('dir:') && !q && shelf ? path(src.id, { shelf: shelf.split('/').slice(0, -1).join('/') || undefined }) : q || shelf || tags.length ? path(src.id) : '/sources')), titleEl, topActions),
    body) as HTMLElement & { dispose?: () => void };
  let gone = false; let page = 0; let hasMore = true; let loading = false; let items: SourceBook[] = []; let allTags: SourceTag[] = [];
  // What a folder's items need: the library's books from this source, the rows to tell when one arrives,
  // and covers and contents read as their cards come near (a few at a time, the ones scrolled past dropped).
  const lib = new Map<string, string>(); const rows = new Map<string, (bookId: string) => void>();
  const lazy = new WeakMap<Element, () => Promise<void>>(); const waiting = new WeakMap<Element, (() => void) & { now?(): void }>();
  // (Those on the screen go first; those only near it wait their turn.)
  const lazyIo = new IntersectionObserver((es) => {
    for (const e of es) {
      const fn = lazy.get(e.target); if (!fn) continue;
      if (e.isIntersecting) {
        const r = e.boundingClientRect; const onScreen = r.bottom > 0 && r.top < window.innerHeight;
        if (!waiting.has(e.target)) waiting.set(e.target, schedule(async () => { if (gone || !lazy.has(e.target)) return; lazy.delete(e.target); lazyIo.unobserve(e.target); await fn(); }, onScreen));
      } else { waiting.get(e.target)?.(); waiting.delete(e.target); }
    }
  }, { root: body, rootMargin: '900px 0px' });
  // (A card queued while near that has come onto the screen goes to the front of the queue.)
  const nowIo = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) waiting.get(e.target)?.now?.(); }, { rootMargin: '0px' });
  const observe: Observe = (el, fn) => { lazy.set(el, fn); lazyIo.observe(el); nowIo.observe(el); };
  const coverless = new Set<() => void>();
  const retryCovers = () => { const fns = [...coverless]; coverless.clear(); for (const fn of fns) fn(); };
  window.addEventListener('kr:covers-retry', retryCovers);
  const retryTimer = window.setInterval(() => { if (coverless.size) retryCovers(); }, 75000);
  // (The page scrolls in its body: that is the place kept for the way back.)
  // (A folder shown from the index that the site says has changed since: drawn again, in place.)
  let stale = false;
  const redraw = () => {
    stale = false; cache.delete(key); items = []; page = 0; hasMore = true; seen.clear(); dupPages = 0; failed = 0; held = false; const top = body.scrollTop;
    grid.replaceChildren(); void more().then(() => { body.scrollTop = top; });
  };
  const changed = (ev: Event) => {
    const d = (ev as CustomEvent<{ source: string; shelf: string }>).detail;
    if (gone || q || d.source !== src.id || d.shelf !== (shelf ?? '')) return;
    // (While a page is still coming, after it.)
    if (loading) stale = true; else redraw();
  };
  window.addEventListener('kr:shelf-changed', changed);
  // (A shelf that depends on tags — filtered by genre, tag or country, sorted by score, or searched — grows as
  // AniList answers for more of its series: drawn again, at most every few seconds.)
  const arr = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
  const byTags = () => !!q || arr(filters.genre).length > 0 || arr(filters.tag).length > 0 || arr(filters.type).length > 0 || String(filters.sort).startsWith('score');
  let tagTimer = 0; let tagAt = 0;
  const tagsChanged = (ev: Event) => {
    const d = (ev as CustomEvent<{ source: string }>).detail;
    if (gone || d.source !== src.id || !byTags() || (shelf && !shelf.startsWith('::'))) return;
    clearTimeout(tagTimer);
    tagTimer = window.setTimeout(() => { tagAt = Date.now(); if (loading) stale = true; else redraw(); showWaiting(); }, Math.max(0, 4000 - (Date.now() - tagAt)));
  };
  window.addEventListener('kr:tags-changed', tagsChanged);
  // (The genres and tags picked, as chips over the shelf: each a tap away from being taken off.)
  const pickRow = h('div', { class: 'src-chips picked-tags', hidden: true });
  body.insertBefore(pickRow, status);
  const drawPicked = () => {
    const picked = [...arr(filters.genre).map((g) => ['genre', g] as const), ...arr(filters.tag).map((g) => ['tag', g] as const)];
    pickRow.hidden = !picked.length;
    pickRow.replaceChildren(...picked.map(([k, v]) => h('button', { type: 'button', class: 'src-chip picked' + (v.startsWith('!') ? ' excluded' : ''), title: t('filterRemove'), onclick: () => {
      const next = { ...filters, [k]: arr(filters[k]).filter((x) => x !== v) }; filters = next; saveFilters(src, next);
      navigate(`${path(src.id, { q, shelf, tags })}${q || shelf || tags.length ? '&' : '?'}v=${Date.now().toString(36)}`, true);
    } }, v.startsWith('!') ? `${t('filterNot')} ${v.slice(1)}` : v, icon('close'))));
  };
  const waitNote = h('p', { class: 'hint tags-waiting', hidden: true });
  body.insertBefore(waitNote, status);
  const showWaiting = () => { const n = src.tagsWaiting?.() ?? 0; waitNote.hidden = !(n > 0 && byTags() && !q); if (!waitNote.hidden) waitNote.textContent = t('tagsStillComing', { n: localDigits(n) }); };
  if (src.tagsWaiting) { drawPicked(); showWaiting(); }
  root.dispose = () => { gone = true; io.disconnect(); lazyIo.disconnect(); nowIo.disconnect(); window.removeEventListener('kr:covers-retry', retryCovers); clearInterval(retryTimer); window.removeEventListener('kr:shelf-changed', changed); window.removeEventListener('kr:tags-changed', tagsChanged); clearTimeout(tagTimer); const c = cache.get(key); if (c) c.scroll = body.scrollTop; };
  // (A web folder's own address, for "Open this folder on the site".)
  const here = src.id.startsWith('dir:') && /^https?:\/\//i.test(src.site ?? '') ? `${src.site.replace(/\/?$/, '/')}${shelf && !shelf.startsWith('::') ? `${shelf.replace(/^\/+|\/+$/g, '')}/` : ''}` : undefined;

  // Shelves (collections, categories, popular/latest) when nothing is searched.
  if (src.shelves) void src.shelves(shelf).then((list) => {
    if (gone || !list.length) return;
    shelfRow.hidden = false;
    if (!hnd) shelfRow.append(h('button', { type: 'button', class: 'chip' + (!shelf ? ' on' : ''), onclick: () => navigate(path(src.id, { q, tags }), true) }, h('span', null, t('allShelves'))));
    for (const s of list) shelfRow.append(h('button', { type: 'button', class: 'chip' + ((shelf ?? (hnd ? 'popular' : '')) === s.id ? ' on' : ''), onclick: () => navigate(path(src.id, { q, shelf: s.id, tags }), true) }, h('span', { dir: 'auto' }, shelfLabel(s)), s.count ? h('small', null, ` ${localDigits(s.count)}`) : null));
    if (shelf && !hnd) { const cur = list.find((s) => s.id === shelf); if (cur) titleEl.replaceChildren(h('span', { dir: 'auto' }, cur.label), h('small', null, src.name)); }
  }).catch(() => undefined);

  // The source's own state (a folder's index): a line with its button, at the top of the source only.
  if (src.status && !q && (!shelf || shelf.startsWith('::'))) {
    const line = h('div', { class: 'src-index' });
    const text = h('small', { class: 'grow', dir: 'auto' });
    line.append(icon('search'), text);
    body.insertBefore(line, status);
    void src.status().then((st) => {
      if (gone || !st) { line.remove(); return; }
      text.textContent = st.text;
      if (!st.action) return;
      const act = st.action;
      const btn = h('button', { type: 'button', class: 'btn small tonal' }, t('indexUpdate')) as HTMLButtonElement;
      btn.textContent = act.label;
      let auto = false;
      const start = () => {
        btn.disabled = true;
        let run = indexRuns.get(src.id);
        if (!run) {
          const r: IndexRun = { text: '', done: Promise.resolve() };
          r.done = act.run((txt) => { r.text = txt; r.on?.(txt); }, () => true, auto).then((changed) => { indexRuns.delete(src.id); r.end?.(true, undefined, changed !== false); }, (e) => { indexRuns.delete(src.id); r.end?.(false, e); });
          indexRuns.set(src.id, r); run = r;
        }
        run.on = (txt) => { text.textContent = txt; };
        run.end = (ok, e, changed) => {
          // (An index made again with nothing new leaves the page as it is: only its line says so.)
          if (ok && !changed) { btn.disabled = false; auto = false; }
          else if (ok) { cache.delete(key); if (!gone) navigate(`${path(src.id, { q, shelf, tags })}${q || shelf || tags.length ? '&' : '?'}v=${Date.now().toString(36)}`, true); }
          else {
            btn.disabled = false; auto = false; text.textContent = (e as SourceError)?.message === 'noSearch' ? t('indexNeedsWalk') : describe(e);
            // (A check in the way: the reader passes it from here, and the index is made at once after.)
            if ((e as SourceError)?.kind === 'cloudflare' && !line.querySelector('.check-btn')) line.append(h('button', { type: 'button', class: 'btn small primary check-btn', onclick: () => void passChallenge(src.site).then(() => { line.querySelector('.check-btn')?.remove(); start(); }) }, t('passCheck')));
          }
        };
        if (run.text) text.textContent = run.text;
      };
      btn.addEventListener('click', () => { auto = false; start(); });
      line.append(btn);
      if (indexRuns.has(src.id) || (st.auto && !autoTried.has(src.id))) { autoTried.add(src.id); auto = true; start(); }
    }).catch(() => line.remove());
  }

  const drawTags = () => {
    const shown = new Map<string, SourceTag>();
    for (const tg of tags) shown.set(tg, { id: tg, label: tg });
    for (const tg of allTags) if (!shown.has(tg.id) && shown.size < 16) shown.set(tg.id, tg);
    tagRow.replaceChildren(); tagRow.hidden = !shown.size;
    for (const tg of shown.values()) {
      const on = tags.includes(tg.id);
      tagRow.append(h('button', { type: 'button', class: 'chip tag' + (on ? ' on' : ''), onclick: () => navigate(path(src.id, { q, shelf, tags: on ? tags.filter((x) => x !== tg.id) : [...tags, tg.id] }), true) }, icon('tag'), h('span', { dir: 'auto' }, tg.label), tg.count ? h('small', null, ` ${localDigits(tg.count)}`) : null));
    }
  };
  const card = (b: SourceBook): HTMLElement => {
    if (b.look === 'hit') return hitRow(src, b, q);
    if (b.look === 'volume' && b.file) return volumeRow(src, b, lib, observe, rows);
    if (b.look === 'series') return seriesHead(src, b, lib, observe, rows);
    const [c1, c2] = coverColors(b.title);
    const cover = h('div', { class: 'src-cover' + (b.look ? ` ${b.look}` : ''), style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, b.cover ? coverImg(b.cover, hnd) : b.look === 'folder' ? icon('folder') : h('span', { class: 'src-cover-title', dir: 'auto' }, b.title));
    const el = h('button', { type: 'button', class: 'src-card' + (b.look ? ` ${b.look}` : ''), title: b.title, onclick: () => navigate(b.openShelf !== undefined ? path(src.id, { shelf: b.openShelf }) : bookPath(src.id, b.id)) },
      cover,
      b.badge ? h('span', { class: 'src-badge left' }, b.badge) : null,
      b.lang ? h('span', { class: 'src-badge right' }, langNameOf(b.lang, getLang())) : null,
      h('span', { class: 'src-title', dir: 'auto' }, b.title),
      b.author ? h('span', { class: 'src-author', dir: 'auto' }, b.author) : null,
      formatMarks(b.formats),
      b.description && src.id === 'shamela' && q && String(filters.mode) !== 'titles' ? h('span', { class: 'src-snippet', dir: 'auto' }, b.description) : null);
    // Held: added to the library from here, with the tags asked (as Mihon's long press in Browse).
    onHoldOrContext(el, () => void holdAdd(src, b, lib, hnd ?? null, rows, el));
    // A book already in the library (fetched from here before): marked so, and opened from its card.
    if (b.look !== 'folder' && (lib.has(b.id) || b.alts?.some((a) => lib.has(a.id)))) { el.classList.add('in-library'); cover.append(h('span', { class: 'have-mark' }, icon('check'), t('inLibrary'))); }
    // A folder: its first volume's cover (or its own picture) as it comes near, how many volumes it holds.
    if (b.look === 'folder' && b.openShelf !== undefined && src.folderCover) {
      // (The series' volumes in the library: counted on its card.)
      const mine = inShelf(lib, b.openShelf);
      // (New volumes as they are now: a series seen since the shelf was drawn has none any more.)
      const fresh = src.freshNow?.(b.openShelf) ?? b.fresh ?? 0;
      const freshMark = () => (fresh ? h('span', { class: 'fresh-mark', title: t('notifyTitleVolumes') }, signed(fresh)) : null);
      if (fresh) cover.append(freshMark()!);
      let badged = false;
      const fill = (p: { cover?: string; count?: number } | null) => {
        if (p?.cover) { cover.classList.add('has-img'); cover.replaceChildren(h('img', { src: p.cover, alt: '', referrerpolicy: 'no-referrer', onerror: () => { cover.classList.remove('has-img'); retryLater(); } }), h('span', { class: 'folder-mark' }, icon('folder')), ...(fresh ? [freshMark()!] : [])); }
        if (badged || !p || ((p as { provisional?: boolean }).provisional && !p.count)) return; badged = true;
        if (p.count && !b.badge) el.append(h('span', { class: 'src-badge left' }, countVolumes(p.count)));
        if (mine) el.append(h('span', { class: 'src-badge right have', title: t('inLibrary') }, icon('check'), p.count ? `${localDigits(mine)}/${localDigits(p.count)}` : localDigits(mine)));
      };
      // (A card left without a cover — the site checking, a file that would not read, its tags not yet known —
      // is tried again when something changes, not left blank for good.)
      const run = async () => { cover.classList.add('loading'); try { const p = await src.folderCover!(b.openShelf!).catch(() => null); fill(p); if (!p?.cover) retryLater(); } finally { cover.classList.remove('loading'); } };
      const retryLater = () => { coverless.add(() => { if (el.isConnected && !cover.classList.contains('has-img')) observe(el, run); }); };
      const now = src.folderCoverNow?.(b.openShelf);
      if (now?.cover && !now.provisional) fill(now);
      else { if (now) fill(now); observe(el, run); }
    }
    return el;
  };
  // (The end of the shelf: a spinner while the next page comes, and what went wrong with it — down here, where
  // the reader is, not at the top out of sight.)
  const tail = h('div', { class: 'src-tail' });
  body.insertBefore(tail, sentinel);
  const seen = new Set<string>(); let dupPages = 0; let failed = 0; let held = false;
  // (A screen and a half ahead, as LNReader asks for its next page: the shelf goes on without a wait.)
  const nearEnd = () => sentinel.getBoundingClientRect().top < window.innerHeight * 2.5;
  const more = async () => {
    if (gone || loading || !hasMore || held) return;
    loading = true; status.textContent = page === 0 ? t('loading') : '';
    if (page > 0) tail.replaceChildren(h('div', { class: 'spinner small' }));
    try {
      const f: FilterValues = { ...filters, tags };
      const r = await src.browse(q, f, page + 1, shelf ?? (hnd ? 'popular' : undefined));
      if (gone) return;
      page++; hasMore = r.hasMore; failed = 0; tail.replaceChildren();
      // (A site that gives the same novels again for the next page — it ignores the page asked for, or wraps
      // round — shows each once; two pages of nothing new are its end.)
      const fresh = r.items.filter((b) => { const k = b.id; if (seen.has(k)) return false; seen.add(k); return true; });
      if (r.items.length && !fresh.length) { if (++dupPages >= 2) hasMore = false; } else dupPages = 0;
      items.push(...fresh);
      if (r.tags?.length && page === 1) { allTags = r.tags; drawTags(); }
      if (r.title && page === 1 && (q || !shelf || !src.shelves || src.id.startsWith('dir:'))) titleEl.replaceChildren(h('span', { dir: 'auto' }, r.title), h('small', null, src.name));
      for (const b of fresh) grid.append(card(b));
      if (items.length) status.textContent = '';
      else if (r.empty) status.replaceChildren(h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('folder')), h('p', { dir: 'auto' }, r.empty.text),
        ...(r.empty.url ? [h('button', { type: 'button', class: 'btn tonal', onclick: () => void openSite(r.empty!.url!) }, icon('globe'), t('openFolderOnSite'))] : [])));
      else status.textContent = t('noResults');
      cache.set(key, { items: [...items], page, hasMore, tags: allTags, title: r.title, scroll: 0 });
      // (The last twenty pages kept for the way back, the oldest let go.)
      while (cache.size > 20) cache.delete(cache.keys().next().value as string);
      // (A short page leaves the end of the shelf in view: the next one is asked for without a scroll.)
      if (hasMore) requestAnimationFrame(() => { if (!gone && nearEnd()) void more(); });
    } catch (e) {
      if (gone) return;
      if (page === 0) { showError(status, e, () => { hasMore = true; held = false; void more(); }, src, here); hasMore = false; return; }
      // (A later page that failed does not end the shelf, as LNReader has it: asked again once a moment
      // later, then the error shown at the bottom with a button to try again.)
      tail.replaceChildren();
      if (++failed === 1) { held = true; setTimeout(() => { held = false; if (!gone && nearEnd()) void more(); }, 2500); return; }
      held = true;
      showError(tail, e, () => { held = false; failed = 0; tail.replaceChildren(); void more(); }, src, here);
    } finally { loading = false; if (stale && !gone) redraw(); }
  };
  const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) void more(); }, { root: body, rootMargin: '0px 0px 1200px 0px' });
  // (Scrolling near the end asks for the next page before the end is in sight.)
  let scrollRaf = 0;
  body.addEventListener('scroll', () => { if (scrollRaf) return; scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; if (!gone && hasMore && !loading && !held && nearEnd()) void more(); }); }, { passive: true });
  const had = cache.get(key);
  // (A folder's rows know which of its files are in the library before they are drawn.)
  // (What is in the library already, from any source: said on its card, as Mihon marks «In library».)
  const ready = fromSource(src.id).then((m) => { for (const [k, v] of m) lib.set(k, v); }).catch(() => undefined);
  void ready.then(() => { if (!gone) io.observe(sentinel); });
  if (had) void ready.then(() => { if (gone) return; items = [...had.items]; for (const b of items) seen.add(b.id); page = had.page; hasMore = had.hasMore; allTags = had.tags; drawTags(); for (const b of items) grid.append(card(b)); if (had.title && (q || !shelf || !src.shelves || src.id.startsWith('dir:'))) titleEl.replaceChildren(h('span', { dir: 'auto' }, had.title), h('small', null, src.name)); requestAnimationFrame(() => { body.scrollTop = had.scroll; }); });
  else void ready.then(() => void more());
  if (src.needsApp && isWeb()) status.replaceChildren(h('p', { class: 'hint warn' }, t('sourceNeedsApp')));
  if (src.id === 'shamela' && q && String(filters.mode) !== 'titles' && !link.isConnected() && (String(filters.mode) === 'chapters' || String(filters.engine) === 'link' || /^(root|wild)$/.test(String(filters.match)))) status.replaceChildren(signInNote());
  return root;
}

/** A cover from a site: loaded as a picture; one the site refuses to a bare request is fetched with the
 *  extension's headers. */
/** A cover that opens on its own when tapped (Mihon's cover view): whatever picture it holds then — given by the
 *  source, or read from the file later. For a title in the library (`ids`: the source's ids for it), a picture
 *  of one's own can take its place. */
function coverTap(el: HTMLElement, src: Source, title: string, hnd?: Handle, ids: string[] = [], file?: () => SourceFile | undefined): void {
  el.addEventListener('click', (e) => {
    const img = el.querySelector('img'); if (!img) return;
    e.preventDefault(); e.stopPropagation();
    openCover(img, src, title, hnd, ids, file?.());
  });
}
/** Where a cover at full size comes from, for the one shown small: the file it was read from (an EPUB's own
 *  picture, a PDF's first page), AniList's biggest, or — a site's — the same address. */
function fullOf(url: string, file?: SourceFile): (() => Promise<Blob | null>) | undefined {
  const origin = coverSource(url) ?? (file && /^(epub|pdf)$/.test(file.ext) ? { url: file.url, ext: file.ext, size: file.size } : undefined);
  if (origin) return () => fullCover(origin);
  // (AniList's covers: "large" on a shelf, "extraLarge" — its /cover/large/ address — to look at.)
  if (/anilistcdn\/media\/.*\/cover\/medium\//.test(url)) { const big = url.replace('/cover/medium/', '/cover/large/'); return () => import('../ui/coverview').then((m) => m.coverBytes(big)); }
  return undefined;
}
function openCover(img: HTMLImageElement, src: Source, title: string, hnd?: Handle, ids: string[] = [], file?: SourceFile): void {
  {
    void Promise.all([import('../ui/coverview'), fromSource(src.id)]).then(async ([m, mine]) => {
      const libId = ids.map((x) => mine.get(x)).find(Boolean);
      const book = libId ? await db.getBook(libId) : undefined;
      const headers = hnd ? (hnd.ln?.imageRequestInit?.headers as Record<string, string> | undefined) ?? hnd.my?.headers ?? { referer: hnd.item.site } : undefined;
      const edit: import('../ui/coverview').CoverEdit | undefined = book ? {
        custom: () => book.coverOrig !== undefined,
        set: async (picture) => { const { shrinkCover, forgetCover, coverUrl } = await import('../library'); const small = await shrinkCover(picture); const b = await db.updateBook(book.id, (x) => { if (x.coverOrig === undefined) x.coverOrig = x.cover ?? null; x.cover = small; }); forgetCover(book.id); if (b) book.coverOrig = b.coverOrig; return (b && coverUrl(b)) || ''; },
        restore: async () => { const { forgetCover, coverUrl } = await import('../library'); const b = await db.updateBook(book.id, (x) => { x.cover = x.coverOrig ?? undefined; delete x.coverOrig; }); forgetCover(book.id); delete book.coverOrig; return b ? coverUrl(b) : null; },
      } : undefined;
      const url = img.currentSrc || img.src;
      m.showCover({ url, title, bytes: () => m.coverBytes(url, headers), full: fullOf(url, file), edit });
    });
  }
}
/* A source's covers: straight from the site as any page shows them (the web view's own cache keeps them); a
   site that refuses them so (a referer wanted, a check) through the app's fetcher — remembered by host, so its
   next covers go that way at once, without a refused request first — and those kept on the device. */
const FETCH_HOSTS = 'kr.coverFetchHosts';
const fetchHosts: Set<string> = (() => { try { return new Set(JSON.parse(localStorage.getItem(FETCH_HOSTS) ?? '[]') as string[]); } catch { return new Set<string>(); } })();
const hostOfUrl = (u: string) => { try { return new URL(u).host; } catch { return ''; } };
const COVER_CACHE = 'kr-covers-v1';
const fetched = new Map<string, Promise<string>>();
/** A cover through the app's fetcher: from the device when kept, else fetched and kept (a month, by the
 *  browser's own store); an address for it, made once a session. */
function viaFetcher(url: string, hnd: Handle): Promise<string> {
  let p = fetched.get(url);
  if (p) return p;
  p = (async () => {
    let cache: Cache | null = null;
    try { cache = await caches.open(COVER_CACHE); const hit = await cache.match(url); if (hit && Date.now() - Number(hit.headers.get('x-kr-at') ?? 0) < 30 * 86400000) return URL.createObjectURL(await hit.blob()); } catch { cache = null; }
    const { fetchBytes } = await import('../sources/http');
    const bytes = await fetchBytes(url, undefined, { headers: hnd.ln?.imageRequestInit?.headers ?? hnd.my?.headers ?? { referer: hnd.item.site } });
    const blob = new Blob([bytes.buffer as ArrayBuffer]);
    if (cache) void cache.put(url, new Response(blob, { headers: { 'x-kr-at': String(Date.now()) } })).catch(() => undefined);
    return URL.createObjectURL(blob);
  })();
  p.catch(() => fetched.delete(url));
  fetched.set(url, p);
  // (The last two hundred kept as addresses; the older ones' pictures let go — the device's copy brings one back.)
  while (fetched.size > 200) { const [old, op] = fetched.entries().next().value as [string, Promise<string>]; fetched.delete(old); void op.then((u) => setTimeout(() => URL.revokeObjectURL(u), 30000)).catch(() => undefined); }
  return p;
}
/** The covers of a view's first screen are asked first (eager, high priority); the ones after — the next pages
 *  as the shelf is scrolled — lazily, so pictures far below never hold up the ones being looked at. */
let firstCovers = 0;
export const newCoverScreen = (): void => { firstCovers = 0; };
function coverImg(url: string, hnd?: Handle): HTMLElement {
  const early = firstCovers++ < 12;
  const img = h('img', { class: 'cv-img', alt: '', loading: early ? 'eager' : 'lazy', decoding: 'async', fetchpriority: early ? 'high' : 'auto', referrerpolicy: 'no-referrer' }) as HTMLImageElement;
  img.addEventListener('load', () => img.classList.add('loaded'), { once: true });
  const host = hostOfUrl(url);
  const byFetcher = (learn: boolean) => {
    if (!hnd) { img.remove(); return; }
    void viaFetcher(url, hnd).then((u) => {
      img.src = u;
      // (Learnt only when the fetcher got what the page could not: a picture simply gone teaches nothing.)
      if (learn && host && !fetchHosts.has(host)) { fetchHosts.add(host); try { localStorage.setItem(FETCH_HOSTS, JSON.stringify([...fetchHosts].slice(-200))); } catch { /* this session */ } }
    }).catch(() => img.remove());
  };
  if (hnd && host && fetchHosts.has(host)) { byFetcher(false); return img; }
  img.addEventListener('error', () => {
    if (img.dataset.retried || !hnd) { img.remove(); return; }
    img.dataset.retried = '1';
    byFetcher(true);
  });
  img.src = url;
  return img;
}

function signInNote(): HTMLElement {
  return h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('user')), h('p', null, t('shamelaLinkNeeded')),
    h('button', { type: 'button', class: 'btn primary', onclick: () => void link.connect().catch((e) => toast(describe(e), 'error')) }, icon('user'), t('signIn')),
    h('a', { class: 'btn small', href: 'https://shamela.link/register', target: '_blank', rel: 'noopener' }, icon('external'), t('shamelaLinkRegister')));
}

/** The filter sheet, as Mihon's and the manga sources' are: Reset and Filter on top; each filter a section
 *  that folds (its choices counted on its title); a sort's chosen order turned round by a second tap (its
 *  arrow); a set of choices as boxes to tick — some to tick twice, to leave a choice out (✕) — and a long one
 *  (tags) searchable, in sections by first letter. Applied on «Filter». */
function filterSheet(src: Source, current: FilterValues, apply: (v: FilterValues) => void): void {
  const sh = openSheet(t('filters'), t('close'));
  sh.el.classList.add('filter-sheet');
  let vals: FilterValues = { ...current };
  const defs = src.filters();
  const list = h('div', { class: 'fs-list' });
  const draw = () => list.replaceChildren(...defs.map(row));
  const bar = h('div', { class: 'fs-bar' },
    h('button', { type: 'button', class: 'btn text', onclick: () => { vals = {}; for (const f of defs) vals[f.id] = f.value; draw(); } }, t('resetFilters')),
    h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); apply(vals); } }, icon('check'), t('filterApply')));
  if (!defs.length) { sh.body.append(h('p', { class: 'hint' }, t('noFilters'))); return; }
  sh.body.append(bar, list);
  /** A section that folds: its title (with what is chosen in it, briefly), its body. */
  const fold = (label: string, summary: () => string, body: () => HTMLElement, open: boolean): HTMLElement => {
    const sum = h('small', { class: 'fs-sum', dir: 'auto' }, summary());
    const head = h('button', { type: 'button', class: 'fs-head', 'aria-expanded': String(open) }, h('span', { class: 'fs-title', dir: 'auto' }, label), sum, icon('chevronDown'));
    const sec = h('section', { class: 'fs-sec' + (open ? ' open' : '') }, head);
    let made: HTMLElement | null = null;
    const show = (on: boolean) => { sec.classList.toggle('open', on); head.setAttribute('aria-expanded', String(on)); if (on && !made) { made = body(); sec.append(made); } if (made) made.hidden = !on; };
    head.addEventListener('click', () => show(!sec.classList.contains('open')));
    if (open) show(true);
    (sec as HTMLElement & { refresh?: () => void }).refresh = () => { sum.textContent = summary(); };
    return sec;
  };
  const row = (f: SourceFilter): HTMLElement => {
    if (f.kind === 'toggle') return h('label', { class: 'switch-row' }, h('span', { dir: 'auto' }, f.label), h('input', { type: 'checkbox', checked: vals[f.id] !== false && vals[f.id] !== undefined ? !!vals[f.id] : f.value, onchange: (e: Event) => { vals[f.id] = (e.target as HTMLInputElement).checked; } }));
    if (f.kind === 'text') return h('label', { class: 'field' }, h('span', { dir: 'auto' }, f.label), nameAsked(h('input', { type: 'text', value: String(vals[f.id] ?? ''), dir: 'auto', oninput: (e: Event) => { vals[f.id] = (e.target as HTMLInputElement).value; } }), f.placeholder ?? ''));
    if (f.kind === 'sort') {
      const cur = () => String(vals[f.id] ?? f.value);
      let sec: HTMLElement & { refresh?: () => void };
      const body = () => {
        const box = h('div', { class: 'fs-sort' });
        const paint = () => box.replaceChildren(...f.options.map((o) => {
          const [v, rev] = cur().split(':'); const on = v === o.value;
          return h('button', { type: 'button', class: 'fs-opt' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { vals[f.id] = on && f.reversible ? (rev ? o.value : `${o.value}:rev`) : o.value; paint(); sec.refresh?.(); } },
            h('span', { class: 'fs-arrow' }, on ? icon(rev ? 'arrowUp' : 'arrowDown') : null), h('span', { dir: 'auto' }, o.label));
        }));
        paint(); return box;
      };
      sec = fold(f.label, () => { const [v, rev] = cur().split(':'); const o = f.options.find((x) => x.value === v); return o ? `${o.label}${rev ? ' ↑' : ''}` : ''; }, body, false);
      return sec;
    }
    if (f.kind === 'multi') {
      const get = () => ((vals[f.id] as string[]) ?? []);
      const stateOf = (v: string) => (get().includes(v) ? 1 : get().includes(`!${v}`) ? 2 : 0);
      const summary = () => { const inc = get().filter((x) => !x.startsWith('!')).length, exc = get().length - inc; return [inc ? (f.tri ? t('filterIncluded', { n: localDigits(inc) }) : localDigits(inc)) : '', exc ? t('filterExcluded', { n: localDigits(exc) }) : ''].filter(Boolean).join(' · '); };
      let sec: HTMLElement & { refresh?: () => void };
      const optRow = (o: { value: string; label: string }) => {
        const boxEl = h('span', { class: 'fs-box' });
        const paint = () => { const st = stateOf(o.value); boxEl.className = `fs-box${st === 1 ? ' on' : st === 2 ? ' off' : ''}`; boxEl.replaceChildren(st === 1 ? icon('check') : st === 2 ? icon('close') : ''); b.setAttribute('aria-checked', st === 1 ? 'true' : st === 2 ? 'mixed' : 'false'); };
        const b = h('button', { type: 'button', role: 'checkbox', class: 'fs-opt', onclick: () => {
          const st = stateOf(o.value); const rest = get().filter((x) => x !== o.value && x !== `!${o.value}`);
          vals[f.id] = st === 0 ? [...rest, o.value] : st === 1 && f.tri ? [...rest, `!${o.value}`] : rest;
          paint(); sec.refresh?.();
        } }, boxEl, h('span', { dir: 'auto' }, o.label));
        b.dataset.q = o.label.toLowerCase();
        paint(); return b;
      };
      const body = () => {
        const wrap = h('div', { class: 'fs-multi' });
        const rows = f.options.map(optRow);
        let groups: HTMLElement[] = [];
        if (f.alpha && f.options.length > 30) {
          // (In sections by first letter: 0–9, A, B, …)
          const by = new Map<string, HTMLElement[]>();
          f.options.forEach((o, i) => { const c = o.label.trim()[0]?.toUpperCase() ?? '#'; const k = /[0-9]/.test(c) ? '0–9' : /[A-Z]/.test(c) ? c : '#'; (by.get(k) ?? by.set(k, []).get(k)!).push(rows[i]); });
          groups = [...by.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, rs]) => {
            const g = h('details', { class: 'fold fs-letter' }, h('summary', null, k), ...rs);
            return g;
          });
        }
        if (f.options.length > 12) {
          const find = h('input', { type: 'search', class: 'fs-find', placeholder: t('filterSearchOptions'), dir: 'auto' }) as HTMLInputElement;
          find.addEventListener('input', () => {
            const q = find.value.trim().toLowerCase();
            for (const r of rows) r.hidden = !!q && !r.dataset.q!.includes(q);
            for (const g of groups) { const any = [...g.querySelectorAll<HTMLElement>('.fs-opt')].some((r) => !r.hidden); g.hidden = !any; (g as HTMLDetailsElement).open = !!q && any; }
          });
          wrap.append(find);
        }
        wrap.append(...(groups.length ? groups : rows));
        return wrap;
      };
      sec = fold(f.label, summary, body, false);
      return sec;
    }
    const opts = f.options.map((o): [string, string] => [o.value, o.label]);
    return h('div', { class: 'field' }, h('span', { dir: 'auto' }, f.label), pickButton(f.label, opts, String(vals[f.id] ?? f.value), (v) => { vals[f.id] = v; }, t('close')));
  };
  draw();
}

/** An extension's own settings (a site address to change, a switch…), kept in its storage. */
function extSettingsSheet(hnd: Handle): void {
  const sh = openSheet(t('extSettings'), t('close'));
  const store = readStore(hnd.key);
  const changes: Record<string, unknown> = {};
  const save = (k: string, v: unknown) => { changes[k] = v; };
  // Ours, for every source: how fast its chapters are fetched for offline (kept at once, not on «Done»).
  const pace = paceOf(hnd.key);
  sh.body.append(h('h3', { class: 'section-title' }, t('fetchPace')),
    h('div', { class: 'field' }, h('span', null, t('chaptersAtOnce')), pickButton(t('chaptersAtOnce'), [1, 2, 3, 4].map((n): [string, string] => [String(n), localDigits(String(n))]), String(pace.at), (v) => { pace.at = Number(v); setPace(hnd.key, pace); }, t('close'))),
    h('div', { class: 'field' }, h('span', null, t('pauseBetween')), pickButton(t('pauseBetween'), [0, 1000, 3000, 5000, 10000].map((ms): [string, string] => [String(ms), ms ? countSeconds(ms / 1000) : t('noPause')]), String(pace.pause), (v) => { pace.pause = Number(v); setPace(hnd.key, pace); }, t('close'))),
    h('p', { class: 'hint' }, t('fetchPaceHint')));
  if (hnd.ln?.pluginSettings || hnd.my?.prefs.length) sh.body.append(h('h3', { class: 'section-title' }, t('extOwnSettings')));
  if (hnd.ln?.pluginSettings) {
    for (const [k, s] of Object.entries(hnd.ln.pluginSettings)) {
      const cur = (store[k] as { value?: unknown } | undefined)?.value ?? s.value;
      if (s.type === 'Switch') sh.body.append(h('label', { class: 'switch-row' }, h('span', { dir: 'auto' }, s.label), h('input', { type: 'checkbox', checked: !!cur, onchange: (e: Event) => save(k, (e.target as HTMLInputElement).checked) })));
      else if (s.type === 'Select' && s.options) sh.body.append(h('div', { class: 'field' }, h('span', { dir: 'auto' }, s.label), pickButton(s.label, s.options.map((o): [string, string] => [o.value, o.label]), String(cur ?? ''), (v) => save(k, v), t('close'))));
      else if (s.type === 'CheckboxGroup' && s.options) sh.body.append(h('div', { class: 'field' }, h('span', { dir: 'auto' }, s.label), h('div', { class: 'folder-chips' }, ...s.options.map((o) => { const sel = () => ((changes[k] ?? cur ?? []) as string[]).includes(o.value); const b = h('button', { type: 'button', class: 'chip' + (sel() ? ' on' : ''), onclick: () => { const list = (changes[k] ?? cur ?? []) as string[]; save(k, sel() ? list.filter((x) => x !== o.value) : [...list, o.value]); b.classList.toggle('on', sel()); } }, h('span', { dir: 'auto' }, o.label)); return b; }))));
      else sh.body.append(h('label', { class: 'field' }, h('span', { dir: 'auto' }, s.label), h('input', { type: 'text', value: String(cur ?? ''), dir: 'auto', oninput: (e: Event) => save(k, (e.target as HTMLInputElement).value) })));
    }
  } else if (hnd.my) {
    for (const p of hnd.my.prefs as Record<string, unknown>[]) {
      const k = String(p.key ?? ''); if (!k) continue;
      const et = p.editTextPreference as { title?: string; summary?: string; value?: string } | undefined;
      const lp = p.listPreference as { title?: string; summary?: string; entries?: string[]; entryValues?: string[]; valueIndex?: number } | undefined;
      const cb = (p.checkBoxPreference ?? p.switchPreferenceCompat) as { title?: string; summary?: string; value?: boolean } | undefined;
      const ms = p.multiSelectListPreference as { title?: string; entries?: string[]; entryValues?: string[]; values?: string[] } | undefined;
      const cur = store[k];
      if (et) sh.body.append(h('label', { class: 'field' }, h('span', { dir: 'auto' }, et.title ?? k), h('input', { type: 'text', value: String(cur ?? et.value ?? ''), dir: 'auto', oninput: (e: Event) => save(k, (e.target as HTMLInputElement).value) }), et.summary ? h('small', { class: 'hint' }, et.summary) : null));
      else if (lp) { const opts = (lp.entryValues ?? []).map((v, i): [string, string] => [String(v), String(lp.entries?.[i] ?? v)]); sh.body.append(h('div', { class: 'field' }, h('span', { dir: 'auto' }, lp.title ?? k), pickButton(lp.title ?? k, opts, String(cur ?? lp.entryValues?.[lp.valueIndex ?? 0] ?? ''), (v) => save(k, v), t('close')))); }
      else if (cb) sh.body.append(h('label', { class: 'switch-row' }, h('span', { dir: 'auto' }, cb.title ?? k), h('input', { type: 'checkbox', checked: cur === undefined ? !!cb.value : !!cur, onchange: (e: Event) => save(k, (e.target as HTMLInputElement).checked) })));
      else if (ms) sh.body.append(h('div', { class: 'field' }, h('span', { dir: 'auto' }, ms.title ?? k), h('div', { class: 'folder-chips' }, ...(ms.entryValues ?? []).map((v, i) => { const sel = () => ((changes[k] ?? cur ?? ms.values ?? []) as string[]).includes(String(v)); const b = h('button', { type: 'button', class: 'chip' + (sel() ? ' on' : ''), onclick: () => { const list = (changes[k] ?? cur ?? ms.values ?? []) as string[]; save(k, sel() ? list.filter((x) => x !== String(v)) : [...list, String(v)]); b.classList.toggle('on', sel()); } }, h('span', { dir: 'auto' }, String(ms.entries?.[i] ?? v))); return b; }))));
    }
  }
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    const map = readStore(hnd.key);
    for (const [k, v] of Object.entries(changes)) map[k] = hnd.ln ? { created: new Date().toISOString(), value: v } : v;
    try { localStorage.setItem(`kr.ext.store.${hnd.key}`, JSON.stringify(map)); } catch { /* full */ }
    sh.close();
    if (Object.keys(changes).length) { forgetHandle(hnd.source.id); const { resetSandbox } = await import('../sources/ext/sandbox'); resetSandbox(); navigate(`${path(hnd.source.id)}?v=${Date.now().toString(36)}`, true); toast(t('saved')); }
  } }, icon('check'), t('done')));
}

/* ---------- a book ---------- */
const downloads = new Map<string, { done: number; total: number; live: boolean }>();

function detailsView(src: Source, id: string, hnd?: Handle): HTMLElement & { dispose?: () => void } {
  const body = h('div', { class: 'library-body src-details' });
  const titleEl = h('div', { class: 'title' }, h('span', { dir: 'auto' }, src.name));
  const root = h('div', { class: 'view sources-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back(path(src.id))), titleEl), body) as HTMLElement & { dispose?: () => void };
  let gone = false; root.dispose = () => { gone = true; };
  body.append(h('div', { class: 'center' }, h('div', { class: 'spinner' }), t('loading')));
  void (async () => {
    let d: SourceDetails;
    try { d = await src.details(id); } catch (e) { if (!gone) { body.replaceChildren(); showError(body, e, () => { root.replaceWith(detailsView(src, id, hnd)); }, src); } return; }
    if (gone) return;
    body.replaceChildren();
    titleEl.replaceChildren(h('span', { dir: 'auto' }, d.title));
    const [c1, c2] = coverColors(d.title);
    const bigCover = h('div', { class: 'src-cover big' + (d.cover ? ' cover-tap' : ''), style: { background: `linear-gradient(160deg, ${c1}, ${c2})` } }, d.cover ? coverImg(d.cover, hnd) : h('span', { class: 'src-cover-title', dir: 'auto' }, d.title));
    // The cover tapped: on its own, full screen, to share or save (Mihon's cover view) — and, for a title in the
    // library, a picture of one's own in its place.
    coverTap(bigCover, src, d.title, hnd, [d.id, id], () => d.files.find((x) => x.ext === 'epub') ?? d.files.find((x) => x.ext === 'pdf'));
    // (A file's own cover, read from it, when the source gives none: a volume of a web folder.)
    if (!d.cover && src.peek && d.files.length) {
      const f = d.files.find((x) => x.ext === 'epub') ?? d.files.find((x) => x.ext === 'pdf') ?? d.files[0];
      const sb: SourceBook = { id: d.id, title: d.title, file: f };
      void Promise.resolve(src.peekNow?.(sb) ?? src.peek(sb)).then((p) => { if (p?.cover && !gone) { bigCover.classList.add('cover-tap'); bigCover.replaceChildren(h('img', { src: p.cover, alt: '' })); } }).catch(() => undefined);
    }
    const head = h('div', { class: 'src-head' },
      bigCover,
      h('div', { class: 'src-head-text' },
        copyOnHold(h('h2', { dir: 'auto' }, d.title)),
        d.author ? h('p', { class: 'src-author-line', dir: 'auto' }, d.author) : null,
        h('div', { class: 'src-chips' }, ...[d.year, d.lang ? langNameOf(d.lang, getLang()) : '', d.pages ? (hnd ? countChapters(d.pages) : t('pagesN', { n: localDigits(d.pages) })) : '', d.volumes?.length ? t('volumesN', { n: localDigits(d.volumes.length) }) : '', stateWord(d.badge)].filter(Boolean).map((x) => h('span', { class: 'src-chip' }, x!))),
        d.url ? h('a', { class: 'src-site', href: d.url, target: '_blank', rel: 'noopener' }, icon('external'), ' ', h('bdi', { dir: 'ltr' }, src.site.replace(/^https?:\/\/|\/$/g, ''))) : null));
    body.append(head);
    const actions = h('div', { class: 'src-actions' }); body.append(actions);
    if (hnd) await novelActions(actions, d, hnd, () => gone);
    else if (src.id === 'shamela') await shamelaActions(actions, d, id, () => gone);
    else fileActions(actions, src, d);
    if (d.description) { const p = h('p', { class: 'src-desc', dir: 'auto' }, d.description); const long = d.description.length > 420; if (long) { p.classList.add('clamped'); p.addEventListener('click', () => p.classList.toggle('clamped')); } body.append(p); }
    if (d.tags.length) body.append(h('div', { class: 'folder-chips src-tags' }, ...d.tags.slice(0, 30).map((tg) => h('button', { type: 'button', class: 'chip tag', onclick: () => navigate(path(src.id, hnd ? { q: tg.label } : { tags: [tg.id] })) }, icon('tag'), h('span', { dir: 'auto' }, tg.label)))));
    if (d.meta?.length && !hnd) body.append(h('dl', { class: 'src-meta' }, ...d.meta.flatMap((m) => [h('dt', null, m.label), h('dd', { dir: 'auto' }, m.value)])));
    if (d.chapters?.length) body.append(hnd ? novelChapters(d, hnd) : chaptersList(d, id, () => gone));
    if (d.toc?.length) body.append(tocBlock(d.toc, 40));
  })();
  return root;
}

/** Held on a card (as Mihon adds a title from Browse with a long press): the book or series added to the
 *  library from here — a file fetched, a web novel followed — with the tags asked, or the file to the device. */
/** A series kept in the library without its volumes (as Mihon keeps a title before any chapter is fetched): an
 *  entry that opens the series on its source, where its volumes are read about and fetched when wanted. */
async function seriesRef(srcId: string, link: string): Promise<Book | undefined> {
  return (await db.allBooks()).find((x) => x.format === 'series' && x.remote?.source === srcId && x.remote?.link === link);
}
async function addSeriesRef(srcId: string, link: string, title: string, author: string | undefined, img: HTMLImageElement | null | undefined, hnd?: Handle): Promise<Book> {
  const had = await seriesRef(srcId, link); if (had) return had;
  let cover: Blob | undefined;
  if (img) { try { const { coverBytes } = await import('../ui/coverview'); const { shrinkCover } = await import('../library'); const headers = hnd ? (hnd.ln?.imageRequestInit?.headers as Record<string, string> | undefined) ?? hnd.my?.headers ?? { referer: hnd.item.site } : undefined; cover = await shrinkCover(await coverBytes(img.currentSrc || img.src, headers)); } catch { /* no cover */ } }
  const file = new File(['{}'], `${title}.series.json`, { type: 'application/json' });
  const book: Book = { id: uid(), title, author, format: 'series', fileName: file.name, mime: file.type, size: 0, addedAt: Date.now(), bookmarks: [], highlights: [], cover, remote: { source: srcId, id: link, link, online: true } };
  await db.putFile(book.id, file); await db.putBook(book);
  return book;
}
/** The button that keeps a series in the library (or no longer), its volumes left on the source. */
function seriesRefButton(srcId: string, link: string, title: string, author: () => string | undefined, img: () => HTMLImageElement | null | undefined, hnd?: Handle): HTMLButtonElement {
  const btn = h('button', { type: 'button', class: 'btn tonal series-follow' }) as HTMLButtonElement;
  let have: Book | undefined;
  const draw = () => { btn.replaceChildren(icon(have ? 'heartFill' : 'heart'), h('span', null, have ? t('inLibrary') : t('addSeriesToLibrary'))); btn.classList.toggle('on', !!have); };
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    try {
      if (have) { const { removeBooks } = await import('../library'); await removeBooks([have.id]); have = undefined; toast(t('removedFromLibrary')); }
      else { have = await addSeriesRef(srcId, link, title, author(), img(), hnd); toast(t('seriesAddedOnline')); }
    } catch (e) { toast(describe(e), 'error'); }
    finally { btn.disabled = false; draw(); }
  });
  draw(); void seriesRef(srcId, link).then((b) => { have = b; draw(); });
  return btn;
}

/** Titles the same once case, marks, punctuation and «Vol. 3»-like tails are set aside. */
const normTitle = (x: string) => x.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\b(vol(ume)?|chapter|ch|season|part)\.?\s*\d+.*$/i, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
function similar(a: string, b: string): boolean {
  const x = normTitle(a), y = normTitle(b); if (!x || !y) return false; if (x === y) return true;
  if (Math.min(x.length, y.length) >= 6 && (x.includes(y) || y.includes(x))) return true;
  const wa = new Set(x.split(' ').filter((w) => w.length > 2)), wb = new Set(y.split(' ').filter((w) => w.length > 2)); if (wa.size < 2 || wb.size < 2) return false;
  let both = 0; for (const w of wa) if (wb.has(w)) both++; return both / Math.max(wa.size, wb.size) >= 0.75;
}
/** Library entries with a name like this one (Mihon's «Possible duplicates»): open one of them, or add anyway. */
async function duplicatesFirst(title: string): Promise<boolean> {
  const dup = (await db.allBooks()).filter((x) => similar(x.title, title)).slice(0, 6); if (!dup.length) return true;
  return new Promise<boolean>((resolve) => {
    const sh = openSheet(t('possibleDuplicates'), t('close')); let done = false; const end = (v: boolean) => { if (done) return; done = true; resolve(v); };
    sh.body.append(h('p', { class: 'hint' }, t('possibleDuplicatesHint')), h('div', { class: 'dest-list' }, ...dup.map((x) => h('button', { type: 'button', class: 'dest-row', onclick: () => { end(false); sh.close(); navigate(x.format === 'series' && x.remote?.link ? x.remote.link : `/read/${x.id}`); } }, icon('books'), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, x.title), x.author ? h('small', { class: 'src', dir: 'auto' }, x.author) : null)))));
    sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => { end(false); sh.close(); } }, t('cancel')), h('button', { type: 'button', class: 'btn primary', onclick: () => { end(true); sh.close(); } }, icon('plus'), t('addAnyway')));
    void import('../ui/pdftools').then((m) => m.onSheetClosed(sh.el, () => end(false)));
  });
}
/**
 * A cover held in a source's list (Mihon's long press in Browse): a series or a web novel not in the library yet goes
 * straight in — its volumes or chapters left on the source, nothing downloaded —, after a look for entries with the
 * same name and the reader's tags asked; anything else (a file, something already there) gets the sheet of choices.
 */
async function holdAdd(src: Source, b: SourceBook, lib: Map<string, string>, hnd: Handle | null, rows: Map<string, (bookId: string) => void>, coverEl?: HTMLElement): Promise<void> {
  const inLib = lib.get(b.id) ?? (b.alts ?? []).map((a) => lib.get(a.id)).find(Boolean);
  const series = b.look === 'series'; const novel = !!hnd && !b.file && b.look !== 'folder' && !series;
  if (inLib || (!series && !novel)) return quickAdd(src, b, lib, hnd, rows, coverEl);
  const link = series ? bookPath(src.id, b.id) : '';
  if (series && await seriesRef(src.id, link)) return quickAdd(src, b, lib, hnd, rows, coverEl);
  try {
    if (!(await duplicatesFirst(b.title))) return;
    const place = await askPlacement(`${src.id}|${b.id}`, b.title); if (place.deviceOnly) return quickAdd(src, b, lib, hnd, rows, coverEl);
    let book: Book;
    if (series) book = await addSeriesRef(src.id, link, b.title, b.author, coverEl?.querySelector('img'), hnd ?? undefined);
    else { const d = await src.details(b.id); const nv = d.raw as WebNovel; book = (await findInLibrary(nv.src, nv.path)) ?? await addNovelToLibrary(nv, await coverBlob(d.cover, hnd!)); }
    if (place.tags?.length) await db.updateBook(book.id, (x) => { x.tags = [...new Set([...(x.tags ?? []), ...place.tags!])]; });
    lib.set(b.id, book.id); rows.get(b.id)?.(book.id);
    if (coverEl) { coverEl.classList.add('in-library'); const cv = coverEl.querySelector('.src-cover, .cover') ?? coverEl; if (!cv.querySelector('.have-mark')) cv.append(h('span', { class: 'have-mark' }, icon('check'), t('inLibrary'))); }
    toast(t('addedToLibrary'));
  } catch (e) { if (!/^cancelled/.test(String((e as Error)?.message ?? e))) toast(String((e as Error)?.message ?? e), 'error'); }
}
async function quickAdd(src: Source, b: SourceBook, lib: Map<string, string>, hnd: Handle | null, rows: Map<string, (bookId: string) => void>, coverEl?: HTMLElement): Promise<void> {
  const sh = openSheet(b.title, t('close'));
  sh.body.style.fontFamily = 'var(--font-ui)';
  if (b.author) sh.body.append(h('p', { class: 'hint', dir: 'auto' }, b.author));
  const list = h('div', { class: 'dest-list' }); sh.body.append(list);
  const row = (ic: IconName, label: string, fn: () => void | Promise<void>, cls = '') => list.append(h('button', { type: 'button', class: `dest-row ${cls}`, onclick: () => { sh.close(); void Promise.resolve(fn()).catch((e) => { if (!/^(cancelled|deviceOnly)$/.test((e as Error)?.message ?? '')) toast(describe(e), 'error'); }); } }, icon(ic), h('span', { class: 'name', dir: 'auto' }, label)));
  const inLib = lib.get(b.id) ?? (b.alts ?? []).map((a) => lib.get(a.id)).find(Boolean);
  if (inLib) row('play', `${t('inLibrary')} · ${t('open')}`, () => navigate(`/read/${inLib}`));
  // (The card's cover, on its own: Mihon's cover view, from the shelf.)
  const shown = coverEl?.querySelector('img');
  if (shown) row('images', t('viewCover'), () => openCover(shown, src, b.title, hnd ?? undefined, [b.id], b.file));
  if (b.file && !inLib) {
    const file = b.file; const title = b.title;
    const go = async (deviceOnly: boolean) => {
      const place = deviceOnly ? { deviceOnly: true } : b.group ? await askPlacement(`${src.id}|${b.group}`, b.group) : await askPlacement(`${src.id}|${b.id}`, title);
      if (place.deviceOnly && !deviceOnly) { /* chosen in the sheet */ }
      const book = await fetchVolume(src, b.id, title, file, () => undefined, b.group ? { name: b.group, index: b.volume, source: src.id, shelf: b.shelf } : undefined, place.tags, place.deviceOnly || deviceOnly);
      lib.set(b.id, book.id); rows.get(b.id)?.(book.id); toast(t('addedToLibrary'));
    };
    row('plus', t('addToLibrary'), () => go(false));
    row('download', t('deviceOnly'), () => go(true));
  }
  if (b.look === 'series' || (b.look === 'folder' && b.openShelf !== undefined)) {
    const link = b.look === 'series' ? bookPath(src.id, b.id) : path(src.id, { shelf: b.openShelf });
    // (Kept in the library without its volumes: the entry opens the series here, its volumes fetched when wanted.)
    const ref = await seriesRef(src.id, link);
    if (ref) row('heartFill', `${t('inLibrary')} · ${t('open')}`, () => navigate(link));
    else row('plus', t('addSeriesToLibrary'), async () => { await addSeriesRef(src.id, link, b.title, b.author, shown, hnd ?? undefined); toast(t('seriesAddedOnline')); });
    row('download', t('seriesInSource'), () => navigate(link));
  }
  if (hnd && !b.file && b.look !== 'folder' && b.look !== 'series') {
    // A web novel: followed in the library (its chapters read online, fetched later from its page).
    row('plus', t('addToLibrary'), async () => {
      const d = await src.details(b.id); const novel = d.raw as WebNovel;
      const had = await findInLibrary(novel.src, novel.path);
      const book = had ?? await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
      const place = await askPlacement(`${src.id}|${b.id}`, b.title);
      if (place.tags?.length) await db.updateBook(book.id, (x) => { x.tags = [...new Set([...(x.tags ?? []), ...place.tags!])]; });
      lib.set(b.id, book.id); toast(t('addedToLibrary'));
    });
  }
  row('info', t('details'), () => navigate(b.openShelf !== undefined ? path(src.id, { shelf: b.openShelf }) : bookPath(src.id, b.id)));
}

/** What a book can be fetched in, told at a glance (the archive says so for every book): EPUB — the format
 *  that reads best — marked present or, in red, not available; the other formats after it; a book that can
 *  be fetched in nothing marked so in red. Nothing for a source that does not say. */
function formatMarks(formats: string[] | undefined): HTMLElement | null {
  if (!formats) return null;
  const row = h('span', { class: 'src-formats' });
  if (!formats.length) { row.append(h('span', { class: 'src-fmt missing' }, t('notAvailable'))); return row; }
  row.append(formats.includes('EPUB') ? h('span', { class: 'src-fmt ok' }, 'EPUB') : h('span', { class: 'src-fmt missing' }, `EPUB (${t('notAvailable')})`));
  for (const f of formats.filter((f) => f !== 'EPUB').slice(0, 3)) row.append(h('span', { class: 'src-fmt ok' }, f));
  return row;
}

/** archive.org and the like: a button per file, the fetched one going into the library. A work in parts
 *  (volumes as several PDFs) is fetched merged into one book, or as separate books (a series). */
function fileActions(box: HTMLElement, src: Source, d: SourceDetails): void {
  const marks = formatMarks(d.formats); if (marks) box.append(marks);
  if (!d.files.length) { box.append(h('p', { class: 'hint src-na' }, d.badge === 'borrow only' ? t('borrowOnly') : t('noFilesOffered'))); return; }
  const folder = src.id.startsWith('dir:');
  const list = h('div', { class: 'src-files' });
  // (A folder's file already in the library opens from here.)
  if (folder) void fromSource(src.id).then((m) => { const id = m.get(d.id); if (id) list.replaceChildren(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => navigate(`/read/${id}`) }, icon('play'), h('span', { class: 'grow' }, `${t('inLibrary')} · ${t('open')}`))); });
  const fileButton = (f: SourceFile, label: string, name?: string): HTMLButtonElement => {
    const btn = h('button', { type: 'button', class: 'btn tonal src-file' }, icon('download'), h('span', { class: 'grow' }, label), f.size ? h('small', null, formatBytes(f.size)) : null) as HTMLButtonElement;
    // (A download of this file under way from before — the page was left and come back to: followed.)
    if (folder) void import('../downloads').then(({ downloadOf }) => { const dd = downloadOf(src.id, d.id, f.url); if (dd?.state === 'running') btn.click(); });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const progress = (p: { pct: number; got: number; total: number; speed?: number }) => { btn.replaceChildren(icon('download'), h('span', { class: 'grow' }, p.total ? `${formatPercent(p.pct)} · ${formatBytes(p.got)} / ${formatBytes(p.total)}${p.speed ? ` · ${t('perSecond', { n: formatBytes(p.speed) })}` : ''}` : p.got ? formatBytes(p.got) : `${label}…`)); };
        // (A web folder's file is remembered as coming from there, so its row and page say "Open" after.)
        const added = folder ? [await fetchVolume(src, d.id, d.title, f, progress)] : await importFiles([await fetchOne(f, progress, name)]);
        if (!added.length) throw new Error(t('convertFailed'));
        // (Remembered as coming from here: its card says «In library» after.)
        if (!folder) await db.updateBook(added[0].id, (b) => { b.remote ??= { source: src.id, id: d.id }; });
        toast(t('addedToLibrary'));
        btn.replaceWith(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => navigate(`/read/${added[0].id}`) }, icon('play'), h('span', { class: 'grow' }, `${label} · ${t('open')}`)));
      } catch (e) { btn.disabled = false; btn.replaceChildren(icon('download'), h('span', { class: 'grow' }, label)); if (f.size) btn.append(h('small', null, formatBytes(f.size))); if (!/^(cancelled|deviceOnly)$/.test((e as Error)?.message ?? '')) toast(describe(e), 'error'); }
    });
    return btn;
  };
  const safeTitle = d.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || d.id;
  const fetchOne = async (f: SourceFile, onProgress: (p: { pct: number; got: number; total: number }) => void, name?: string): Promise<File> => {
    const file = await src.fetchFile!(d, f, onProgress);
    return name ? new File([file], name, { type: file.type }) : file;
  };
  const partName = (f: SourceFile, i: number) => { if (f.name) return f.name; const m = /(\d+)(?!.*\d)/.exec(f.id.replace(/\.[a-z0-9]+$/i, '')); return `${safeTitle} ${m ? Number(m[1]) : i + 1}.${f.ext}`; };
  for (const f of d.files) {
    if (!f.parts?.length) { list.append(fileButton(f, f.label)); continue; }
    const parts = f.parts;
    const group = h('div', { class: 'src-parts' });
    group.append(h('div', { class: 'src-parts-head' }, h('b', null, `${f.label} · ${t('partsN', { n: localDigits(parts.length) })}`), f.size ? h('small', null, formatBytes(f.size)) : null));
    // Merged into one book: PDFs page after page, texts one after another.
    if (f.ext === 'pdf' || f.ext === 'txt') {
      const merged = h('button', { type: 'button', class: 'btn tonal src-file' }, icon('download'), h('span', { class: 'grow' }, t('fetchMerged'))) as HTMLButtonElement;
      merged.addEventListener('click', async () => {
        merged.disabled = true; const say = (txt: string) => merged.replaceChildren(icon('download'), h('span', { class: 'grow' }, txt));
        try {
          const got: File[] = [];
          for (const [i, part] of parts.entries()) { say(t('fetchingPart', { n: localDigits(i + 1), total: localDigits(parts.length) })); got.push(await fetchOne(part, () => undefined)); }
          let file: File;
          if (f.ext === 'pdf') {
            say(t('mergingParts'));
            const { mergePdfs } = await import('../pdftools');
            const bytes = await mergePdfs(await Promise.all(got.map(async (g) => ({ name: g.name, bytes: new Uint8Array(await g.arrayBuffer()) }))));
            file = new File([bytes.buffer as ArrayBuffer], `${safeTitle}.pdf`, { type: 'application/pdf' });
          } else file = new File([(await Promise.all(got.map((g) => g.text()))).join('\n\n')], `${safeTitle}.txt`, { type: 'text/plain' });
          const added = await importFiles([file]);
          if (!added.length) throw new Error(t('convertFailed'));
          toast(t('addedToLibrary'));
          merged.replaceWith(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => navigate(`/read/${added[0].id}`) }, icon('play'), h('span', { class: 'grow' }, `${t('fetchMerged')} · ${t('open')}`)));
        } catch (e) { merged.disabled = false; say(t('fetchMerged')); toast(describe(e), 'error'); }
      });
      group.append(merged);
    }
    // As separate books, each a volume of the series.
    const split = h('button', { type: 'button', class: 'btn tonal src-file' }, icon('books'), h('span', { class: 'grow' }, t('fetchSeparate'))) as HTMLButtonElement;
    split.addEventListener('click', async () => {
      split.disabled = true; const say = (txt: string) => split.replaceChildren(icon('books'), h('span', { class: 'grow' }, txt));
      try {
        const got: File[] = [];
        for (const [i, part] of parts.entries()) { say(t('fetchingPart', { n: localDigits(i + 1), total: localDigits(parts.length) })); got.push(await fetchOne(part, () => undefined, partName(part, i))); }
        const added = await importFiles(got);
        if (!added.length) throw new Error(t('convertFailed'));
        toast(t('addedBooks', { n: countBooks(added.length) }));
        split.replaceWith(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => navigate(`/read/${added[0].id}`) }, icon('play'), h('span', { class: 'grow' }, `${t('fetchSeparate')} · ${t('open')}`)));
      } catch (e) { split.disabled = false; say(t('fetchSeparate')); toast(describe(e), 'error'); }
    });
    group.append(split);
    // Each part on its own, behind a toggle.
    const partList = h('div', { class: 'src-files src-part-list', hidden: true });
    parts.forEach((part, i) => partList.append(fileButton(part, (part.name ?? part.id).replace(/\.[a-z0-9]+$/i, ''), partName(part, i))));
    const tg = h('button', { type: 'button', class: 'btn small src-parts-toggle', onclick: () => { partList.hidden = !partList.hidden; tg.replaceChildren(icon(partList.hidden ? 'chevronDown' : 'chevronUp'), t('eachPart')); } }, icon('chevronDown'), t('eachPart'));
    group.append(tg, partList);
    list.append(group);
  }
  box.append(list);
}

/** A novel from an extension: read from the site, keep in the library, fetch every chapter for offline. */
async function novelActions(box: HTMLElement, d: SourceDetails, hnd: Handle, gone: () => boolean): Promise<void> {
  const novel = d.raw as WebNovel;
  let book = (await findInLibrary(novel.src, novel.path)) ?? null;
  // (The same series already in the library — from another source, or as a book of its own: said, and asked
  // before adding a second.)
  const twin = book ? undefined : await sameNovelElsewhere(novel).catch(() => undefined);
  const twinFrom = twin ? (twin.remote?.source ? (await findItem(twin.remote.source).catch(() => null))?.item.name ?? '' : '') : '';
  const draw = async () => {
    if (gone()) return;
    box.replaceChildren();
    const open = async (chapter?: number) => {
      if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
      if (chapter !== undefined) setJump({ bookId: book.id, kind: 'anchor', id: `${book.id}-c${chapter}` });
      navigate(`/read/${book.id}`);
    };
    const row = h('div', { class: 'src-files' });
    const file = book ? await readNovelFile(book.id) : null;
    // (Where the reading stands, as Mihon's «Resume»: the chapter named.)
    const at = book?.progress ? file?.chapters[book.progress.toc ?? -1]?.name : undefined;
    row.append(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => void open().catch((e) => toast(describe(e), 'error')) }, icon('play'), h('span', { class: 'grow', dir: 'auto' }, at ? `${t('resume')} · ${at}` : book ? t('open') : t('readOnline'))));
    if (!book && twin) box.append(h('div', { class: 'dup-note' }, icon('books'), h('span', { class: 'grow', dir: 'auto' }, twinFrom ? t('dupInLibraryFrom', { source: twinFrom }) : t('dupInLibrary')), h('button', { type: 'button', class: 'btn text small', onclick: () => navigate(`/read/${twin.id}`) }, t('openIt'))));
    if (!book) row.append(h('button', { type: 'button', class: 'btn tonal src-file', onclick: async () => { if (twin && !await confirmSheet({ title: t('addToLibrary'), lines: [twinFrom ? t('dupAddConfirmFrom', { source: twinFrom }) : t('dupAddConfirm')], ok: t('addToLibrary'), plain: true, icon: 'plus' })) return; try { book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd)); toast(t('addedToLibrary')); void draw(); } catch (e) { toast(describe(e), 'error'); } } }, icon('plus'), h('span', { class: 'grow' }, t('addToLibrary'))));
    const have = file?.content ? Object.keys(file.content).length : 0;
    const total = file?.chapters.length ?? novel.chapters.length;
    const offline = book && !book.remote?.online;
    const dkey = `${novel.src}|${novel.path}`;
    const dl = downloads.get(dkey);
    if (offline) row.append(h('span', { class: 'hint src-offline' }, icon('check'), ` ${t('offlineReady')}`));
    else {
      const bar = h('span'); const track = h('div', { class: 'progress-bar', hidden: !dl }, bar);
      const label = h('span', { class: 'grow' }, dl ? t('fetchingChapters', { n: localDigits(dl.done), total: localDigits(dl.total) }) : have ? t('fetchChaptersRest', { n: localDigits(have), total: countChapters(total) }) : t('fetchChapters', { n: countChapters(total) }));
      const btn = h('button', { type: 'button', class: 'btn tonal src-file' }, icon(dl ? 'stop' : 'download'), label) as HTMLButtonElement;
      if (dl) bar.style.width = `${(dl.done / dl.total) * 100}%`;
      btn.addEventListener('click', async () => {
        const running = downloads.get(dkey);
        if (running) { running.live = false; btn.disabled = true; return; }
        try {
          if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
          const state = { done: have, total, live: true }; downloads.set(dkey, state);
          btn.replaceChildren(icon('stop'), label); track.hidden = false;
          const ok = await downloadNovel(book, (done, tot) => { state.done = done; state.total = tot; if (!gone()) { bar.style.width = `${(done / tot) * 100}%`; label.textContent = t('fetchingChapters', { n: localDigits(done), total: localDigits(tot) }); } }, () => state.live);
          downloads.delete(dkey);
          toast(ok ? t('offlineDone') : t('offlineStopped'));
        } catch (e) { downloads.delete(dkey); toast(describe(e), 'error'); }
        book = (await findInLibrary(novel.src, novel.path)) ?? book;
        void draw();
      });
      row.append(btn, track);
    }
    // The novel as an EPUB file to keep or pass on: the chapters not here yet fetched first, the pictures inside.
    const epub = h('button', { type: 'button', class: 'btn tonal src-file' }, icon('file'), h('span', { class: 'grow' }, t('saveAsEpub'))) as HTMLButtonElement;
    epub.addEventListener('click', async () => {
      epub.disabled = true;
      const say = (txt: string) => epub.replaceChildren(icon('file'), h('span', { class: 'grow' }, txt));
      try {
        if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
        const blob = await novelToEpub(book, (step, done, tot) => say(step === 'chapters' ? t('fetchingChapters', { n: localDigits(done), total: localDigits(tot) }) : step === 'pictures' ? t('epubPictures', { n: localDigits(done), total: localDigits(tot) }) : t('epubMaking')));
        const { downloadBlob } = await import('../ui/share');
        downloadBlob(blob, `${novel.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').trim().slice(0, 120) || 'novel'}.epub`);
      } catch (e) { toast(describe(e), 'error'); }
      finally { epub.disabled = false; say(t('saveAsEpub')); }
    });
    row.append(epub);
    // (Every picture of the novel's chapters, in the reader's gallery — those not fetched yet found there.)
    row.append(h('button', { type: 'button', class: 'btn tonal src-file', onclick: async () => {
      try { if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd)); try { sessionStorage.setItem('kr.openGallery', book.id); } catch { /* private mode */ } navigate(`/read/${book.id}`); }
      catch (e) { toast(describe(e), 'error'); }
    } }, icon('images'), h('span', { class: 'grow' }, t('novelPictures'))));
    { const tb = trackButton(hnd.source.id, async () => book?.id, () => void draw()); if (tb) row.append(tb); }
    box.append(row);
    if (book) {
      const checkBtn = h('button', { type: 'button', class: 'btn small' }, icon('refresh'), t('checkChapters')) as HTMLButtonElement;
      checkBtn.addEventListener('click', async () => { checkBtn.disabled = true; try { const n = await checkNovel(book!, false); toast(n ? t('newChaptersFound', { n: countChapters(n) }) : t('noNewChapters')); } catch (e) { toast(describe(e), 'error'); } checkBtn.disabled = false; });
      // (The novel moved to another source — its site gone, or another translating it better: its reading kept.)
      const moveBtn = h('button', { type: 'button', class: 'btn small', onclick: () => void import('../ui/migratesheet').then((m) => m.migrateSheet(book!, (src2, path2) => navigate(`/sources/${src2}/book/${encodeURIComponent(path2)}`, true))) }, icon('convert'), t('migrate'));
      box.append(h('p', { class: 'hint novel-in-library' }, t('novelInLibrary'), ' ', checkBtn, ' ', moveBtn));
    }
  };
  // (A chapter marked or bookmarked below adds the novel to the library: the buttons here say so.)
  box.parentElement?.addEventListener('kr-in-library', () => { void findInLibrary(novel.src, novel.path).then((b) => { book = b ?? book; void draw(); }); });
  await draw();
}
async function coverBlob(url: string | undefined, hnd: Handle): Promise<Blob | undefined> {
  if (!url) return undefined;
  try { const { fetchBytes } = await import('../sources/http'); const bytes = await fetchBytes(url, undefined, { headers: hnd.ln?.imageRequestInit?.headers ?? hnd.my?.headers ?? { referer: hnd.item.site }, retries: 0 }); const { shrinkCover } = await import('../library'); return shrinkCover(new Blob([bytes.buffer as ArrayBuffer])); } catch { return undefined; }
}

/** The chapters of a novel: a list with a box to find one; a chapter opens the book there. A long press picks
 *  chapters (as in Mihon): the picked ones can be fetched for offline, or all of them, or the ones between the
 *  first and the last picked. A chapter already fetched wears a mark. */
function novelChapters(d: SourceDetails, hnd: Handle): HTMLElement {
  const novel = d.raw as WebNovel;
  const list = h('ul', { class: 'plain-list src-chapters novel-chapters' });
  const find = h('input', { type: 'search', class: 'src-search ext-find', placeholder: t('findChapter'), dir: 'auto' }) as HTMLInputElement;
  const bar = h('div', { class: 'selection-bar chapter-sel', hidden: true });
  const title = h('h3', { class: 'section-title' }, `${t('contents')} · ${countChapters(novel.chapters.length)}`);
  const tools = h('div', { class: 'chapter-tools src-chapter-tools' });
  const box = h('section', { class: 'src-chapters-box' }, h('div', { class: 'src-chapters-head' }, title, tools), find, bar, list);
  const picked = new Set<number>();
  let have = new Set<string>();
  // The library's copy, when there is one: which chapters are read (where the reading stands, and marks), which
  // bookmarked — by its own contents index, found from each chapter's address.
  let lib: Book | undefined; let idxOf = new Map<string, number>();
  let reversed = false, hideRead = false, onlyHave = false, onlyStars = false;
  const refreshHave = async () => { const was = lib; lib = await findInLibrary(novel.src, novel.path); if (lib && !was && box.isConnected) box.dispatchEvent(new CustomEvent('kr-in-library', { bubbles: true })); const file = lib ? await readNovelFile(lib.id) : null; have = new Set(Object.keys(file?.content ?? {})); idxOf = new Map((file?.chapters ?? []).map((c, k) => [c.path, k])); };
  const libIdx = (i: number) => idxOf.get(novel.chapters[i].path);
  const isRead = (i: number) => { const k = libIdx(i); return !!lib && k !== undefined && chapterRead(lib, k); };
  const starred = (i: number) => { const k = libIdx(i); return !!lib && k !== undefined && !!lib.chapterStars?.[String(k)]; };
  const current = () => { const k = lib?.progress?.toc; if (k === undefined || !lib?.progress) return -1; const at = [...idxOf].find(([, v]) => v === k)?.[0]; return at ? novel.chapters.findIndex((c) => c.path === at) : -1; };
  /** The library's copy, added first when there is none. */
  const ensure = async () => { if (!lib) { lib = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd)); await refreshHave(); toast(t('addedToLibrary')); } return lib!; };
  const mark = async (idx: number[], read: boolean) => {
    const b = await ensure(); const marks = { ...(b.chapterMarks ?? {}) };
    for (const i of idx) { const k = libIdx(i); if (k !== undefined) marks[String(k)] = read ? 1 : 0; }
    b.chapterMarks = marks; b.chapterMarksAt = Date.now();
    await db.updateBook(b.id, (x) => { x.chapterMarks = marks; x.chapterMarksAt = b.chapterMarksAt; });
    void import('../sync').then((m) => m.scheduleSync()).catch(() => undefined);
    picked.clear(); draw(find.value);
  };
  const star = async (idx: number[]) => {
    const b = await ensure(); const stars = { ...(b.chapterStars ?? {}) };
    const on = !idx.every((i) => starred(i));
    for (const i of idx) { const k = libIdx(i); if (k === undefined) continue; if (on) stars[String(k)] = 1; else delete stars[String(k)]; }
    b.chapterStars = stars; await db.updateBook(b.id, (x) => { x.chapterStars = stars; });
    picked.clear(); draw(find.value);
  };
  const openAt = async (i: number) => {
    let book = await findInLibrary(novel.src, novel.path);
    if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
    // (The chapter found in the library's copy by its address — its list may be older than the site's, or in
    // another order: the site's place of a chapter is not the book's. One the copy does not have yet is
    // added to it first, the chapters it holds kept.)
    const path = novel.chapters[i].path;
    let file = await readNovelFile(book.id);
    let k = file ? file.chapters.findIndex((c) => c.path === path) : -1;
    if (k < 0 && file) {
      const known = new Set(file.chapters.map((c) => c.path));
      const merged = novel.chapters.some((c) => known.has(c.path)) || !file.chapters.length ? novel.chapters : [...file.chapters, ...novel.chapters.filter((c) => !known.has(c.path))];
      file = await saveNovelFile(book, (cur) => ({ ...cur, chapters: merged }));
      k = file.chapters.findIndex((c) => c.path === path);
    }
    setJump({ bookId: book.id, kind: 'anchor', id: `${book.id}-c${Math.max(0, k)}` });
    navigate(`/read/${book.id}`);
  };
  const selecting = () => picked.size > 0;
  const drawBar = () => {
    bar.hidden = !selecting();
    if (!selecting()) return;
    const idx = [...picked].sort((a, b) => a - b);
    const todo = idx.filter((i) => !have.has(novel.chapters[i].path));
    bar.replaceChildren(...[
      h('span', { class: 'grow sel-count' }, countChapters(picked.size)),
      h('button', { type: 'button', class: 'icon-btn', title: t('selectAll'), 'aria-label': t('selectAll'), onclick: () => { novel.chapters.forEach((_, i) => picked.add(i)); draw(find.value); } }, icon('check')),
      h('button', { type: 'button', class: 'icon-btn', title: t('selectBetween'), 'aria-label': t('selectBetween'), onclick: () => { for (let i = idx[0]; i <= idx[idx.length - 1]; i++) picked.add(i); draw(find.value); } }, icon('sort')),
      h('button', { type: 'button', class: 'icon-btn', title: t('markRead'), 'aria-label': t('markRead'), onclick: () => void mark(idx, true) }, icon('check')),
      h('button', { type: 'button', class: 'icon-btn', title: t('markUnread'), 'aria-label': t('markUnread'), onclick: () => void mark(idx, false) }, icon('undo')),
      h('button', { type: 'button', class: 'icon-btn', title: idx.every(starred) ? t('removeBookmark') : t('bookmarkChapter'), 'aria-label': t('bookmarkChapter'), onclick: () => void star(idx) }, icon('bookmark')),
      h('button', { type: 'button', class: 'btn small primary', disabled: !todo.length, onclick: () => void fetchPicked(todo) }, icon('download'), todo.length ? t('downloadN', { n: countChapters(todo.length) }) : t('downloaded')),
      idx.some((i) => have.has(novel.chapters[i].path)) ? h('button', { type: 'button', class: 'icon-btn', title: t('forgetOffline'), 'aria-label': t('forgetOffline'), onclick: () => void forgetPicked(idx) }, icon('trash')) : null,
      h('button', { type: 'button', class: 'icon-btn', title: t('close'), 'aria-label': t('close'), onclick: () => { picked.clear(); draw(find.value); } }, icon('close'))].filter((x): x is HTMLElement => !!x));
  };
  const fetchPicked = async (idx: number[]) => {
    const paths = new Set(idx.map((i) => novel.chapters[i].path));
    picked.clear(); drawBar();
    try {
      let book = await findInLibrary(novel.src, novel.path);
      if (!book) book = await addNovelToLibrary(novel, await coverBlob(d.cover, hnd));
      const key = `${novel.src}|${novel.path}#pick`;
      const state = { done: 0, total: paths.size, live: true }; downloads.set(key, state);
      const say = (done: number, total: number) => { title.textContent = `${t('contents')} · ${t('fetchingChapters', { n: localDigits(done), total: localDigits(total) })}`; };
      const ok = await downloadNovel(book, (done, total) => { state.done = done; state.total = total; say(done, total); }, () => state.live, paths);
      downloads.delete(key);
      toast(ok ? t('chaptersFetched', { n: countChapters(paths.size) }) : t('offlineStopped'));
    } catch (e) { toast(describe(e), 'error'); }
    title.textContent = `${t('contents')} · ${countChapters(novel.chapters.length)}`;
    await refreshHave(); draw(find.value);
  };
  const forgetPicked = async (idx: number[]) => {
    const book = await findInLibrary(novel.src, novel.path); if (!book) return;
    const n = await forgetChapters(book, new Set(idx.map((i) => novel.chapters[i].path)));
    picked.clear(); toast(t('chaptersForgotten', { n: countChapters(n) }));
    await refreshHave(); draw(find.value);
  };
  const draw = (needle: string) => {
    list.replaceChildren();
    const n = searchFormOf(needle).trim();
    const at = current();
    const order = novel.chapters.map((_, i) => i); if (reversed) order.reverse();
    tools.replaceChildren(
      iconButton('sortAsc', t('reverseOrder'), () => { reversed = !reversed; draw(find.value); }, { pressed: reversed }),
      iconButton('filter', t('hideRead'), () => { hideRead = !hideRead; draw(find.value); }, { pressed: hideRead }),
      iconButton('download', t('onlyDownloaded'), () => { onlyHave = !onlyHave; draw(find.value); }, { pressed: onlyHave }),
      iconButton('bookmark', t('onlyBookmarked'), () => { onlyStars = !onlyStars; draw(find.value); }, { pressed: onlyStars }));
    for (const i of order) {
      const c = novel.chapters[i];
      if (n && !searchFormOf(c.name).includes(n)) continue;
      if ((hideRead && isRead(i)) || (onlyHave && !have.has(c.path)) || (onlyStars && !starred(i))) continue;
      const on = picked.has(i); const got = have.has(c.path);
      const b = h('button', { type: 'button', 'aria-pressed': String(on), class: (on ? 'on' : '') + (got ? ' have' : ''), onclick: () => { if (selecting()) { if (on) picked.delete(i); else picked.add(i); draw(find.value); } else void openAt(i).catch((e) => toast(describe(e), 'error')); } },
        on ? icon('check') : got ? h('span', { class: 'have-mark', title: t('downloaded') }, icon('download')) : null,
        h('span', { dir: 'auto', class: 'grow' }, c.name), starred(i) ? h('i', { class: 'star', title: t('bookmarkChapter') }, icon('bookmark')) : null, c.released ? h('span', { class: 'meta' }, shortDate(c.released)) : null);
      onHoldOrContext(b, () => { if (on) picked.delete(i); else picked.add(i); draw(find.value); });
      list.append(h('li', { class: i === at ? 'current' : isRead(i) ? 'read' : undefined }, b));
    }
    if (!list.childElementCount) list.append(h('li', { class: 'none' }, t('noResults')));
    drawBar();
  };
  find.addEventListener('input', () => draw(find.value));
  draw('');
  void refreshHave().then(() => draw(find.value));
  return box;
}
/** What a source says of a work in its own code words — its publishing stands («Ongoing»), or that it is only lent —
 *  in the interface's words; anything else as it came. */
function stateWord(badge?: string): string {
  const key = ({ ongoing: 'alm_RELEASING', completed: 'alm_FINISHED', 'publishing finished': 'alm_FINISHED', 'on hiatus': 'alm_HIATUS', cancelled: 'alm_CANCELLED', 'borrow only': 'borrowOnlyMark' } as Record<string, 'alm_RELEASING' | 'alm_FINISHED' | 'alm_HIATUS' | 'alm_CANCELLED' | 'borrowOnlyMark' | undefined>)[(badge ?? '').trim().toLowerCase()];
  return key ? t(key) : /^unknown$/i.test(badge ?? '') ? '' : badge ?? '';
}
/** Two versions, the old one first and the arrow pointing at the new one, in a right-to-left line too. */
const fromTo = (a: string, b: string): string => `\u2066${a} → ${b}\u2069`;
function shortDate(s: string): string {
  const d = new Date(s); if (isNaN(d.getTime())) return s.length > 16 ? '' : s;
  return d.toLocaleDateString(dateLocale(), { year: '2-digit', month: 'short', day: 'numeric' });
}

/** Shamela: read from the site, keep in the library, fetch whole for offline — and search inside the book. */
async function shamelaActions(box: HTMLElement, d: SourceDetails, id: string, gone: () => boolean): Promise<void> {
  const [bookId, pageId] = id.split('#');
  const info = await readInfo(bookId);
  let book = (await db.allBooks()).find((b) => b.format === 'shamela' && b.remote?.id === bookId) ?? null;
  const draw = async () => {
    if (gone()) return;
    box.replaceChildren();
    const open = async (anchorPage?: number) => {
      if (!book) { book = await addToLibrary(info!); }
      if (anchorPage) setJump({ bookId: book.id, kind: 'anchor', id: `${book.id}-p${anchorPage}` });
      navigate(`/read/${book.id}`);
    };
    const row = h('div', { class: 'src-files' });
    row.append(h('button', { type: 'button', class: 'btn primary src-file', onclick: () => void open(pageId ? Number(pageId) : undefined).catch((e) => toast(describe(e), 'error')) }, icon('play'), h('span', { class: 'grow' }, pageId ? t('readAtPage', { n: localDigits(pageId) }) : book ? t('open') : t('readOnline'))));
    if (!book) row.append(h('button', { type: 'button', class: 'btn tonal src-file', onclick: async () => { try { book = await addToLibrary(info!); toast(t('addedToLibrary')); void draw(); } catch (e) { toast(describe(e), 'error'); } } }, icon('plus'), h('span', { class: 'grow' }, t('addToLibrary'))));
    const file = book ? await readBookFile(book.id) : null;
    const have = file?.content ? Object.keys(file.content).length : 0;
    const offline = book && !book.remote?.online;
    const dl = downloads.get(bookId);
    if (offline) row.append(h('span', { class: 'hint src-offline' }, icon('check'), ` ${t('offlineReady')}`));
    else {
      const bar = h('span'); const track = h('div', { class: 'progress-bar', hidden: !dl }, bar); const label = h('span', { class: 'grow' }, dl ? t('fetchingPages', { n: localDigits(dl.done), total: localDigits(dl.total) }) : have ? t('fetchOfflineRest', { n: localDigits(have), total: localDigits(info!.pages) }) : t('fetchOffline', { n: localDigits(info!.pages) }));
      const btn = h('button', { type: 'button', class: 'btn tonal src-file' }, icon(dl ? 'stop' : 'download'), label) as HTMLButtonElement;
      if (dl) { bar.style.width = `${(dl.done / dl.total) * 100}%`; }
      btn.addEventListener('click', async () => {
        const running = downloads.get(bookId);
        if (running) { running.live = false; btn.disabled = true; return; }
        try {
          if (!book) book = await addToLibrary(info!);
          const state = { done: have, total: info!.pages, live: true }; downloads.set(bookId, state);
          btn.replaceChildren(icon('stop'), label); track.hidden = false;
          const ok = await downloadBook(book, (done, total) => { state.done = done; state.total = total; if (!gone()) { bar.style.width = `${(done / total) * 100}%`; label.textContent = t('fetchingPages', { n: localDigits(done), total: localDigits(total) }); } }, () => state.live);
          downloads.delete(bookId);
          toast(ok ? t('offlineDone') : t('offlineStopped'));
        } catch (e) { downloads.delete(bookId); toast(describe(e), 'error'); }
        book = (await db.allBooks()).find((b) => b.format === 'shamela' && b.remote?.id === bookId) ?? book;
        void draw();
      });
      row.append(btn, track);
    }
    box.append(row);
    if (book) box.append(h('p', { class: 'hint' }, t('shamelaInLibrary')));
    // Searching inside the book: on the site itself (no account), or through وصلة الشاملة when chosen.
    const sbox = h('div', { class: 'src-book-search' });
    const input = h('input', { type: 'search', placeholder: t('searchInThisBook'), dir: 'auto' }) as HTMLInputElement;
    const results = h('div', { class: 'src-hits' });
    const run = async () => {
      const q = input.value.trim(); if (!q) return;
      results.replaceChildren(h('div', { class: 'hint' }, t('searching')));
      const useLink = link.isConnected() && String(filterValues(shamelaSource).engine ?? 'site') === 'link';
      try {
        if (useLink) {
          const r = await link.searchPages(q, { scope: { book_ids: [Number(bookId)] }, limit: 30 });
          results.replaceChildren(h('div', { class: 'hint' }, t('resultsCount', { n: r.total_hits })));
          for (const hit of r.results) {
            const snip = h('span', { class: 'ctx', dir: 'auto' }); snip.innerHTML = (hit.snippet_body || hit.snippet_foot || '').replace(/<(?!\/?mark>)[^>]*>/g, '');
            results.append(h('button', { type: 'button', class: 'src-hit', onclick: () => void open(hit.page_id).catch((e) => toast(describe(e), 'error')) }, h('b', null, hit.printed_page ? `ص ${hit.printed_page}` : `#${hit.page_id}`), snip));
          }
        } else {
          const { siteSearch, siteTerm } = await import('../sources/shamela');
          let pageNo = 1; const draw = async () => {
            const r = await siteSearch(siteTerm(q, 'words'), { page: pageNo, books: [Number(bookId)] });
            if (pageNo === 1) results.replaceChildren(h('div', { class: 'hint' }, r.total !== undefined ? t('resultsCount', { n: r.total }) : r.hits.length ? '' : t('noResults')));
            results.querySelector('.src-more-btn')?.remove();
            for (const hit of r.hits) { const snip = h('span', { class: 'ctx', dir: 'auto' }); snip.innerHTML = hit.snippet; results.append(h('button', { type: 'button', class: 'src-hit', onclick: () => void open(hit.page).catch((e) => toast(describe(e), 'error')) }, h('b', null, hit.printed ? `ص ${hit.printed}` : `#${localDigits(hit.page)}`), snip)); }
            if (r.next) results.append(h('button', { type: 'button', class: 'btn tonal src-more-btn', onclick: () => { pageNo = r.next!; void draw().catch((e) => results.append(h('div', { class: 'hint' }, describe(e)))); } }, t('loadMore')));
          };
          await draw();
        }
      } catch (e) { results.replaceChildren(h('div', { class: 'hint' }, describe(e))); }
    };
    sbox.append(h('form', { class: 'src-search-row', onsubmit: (e: Event) => { e.preventDefault(); void run(); } }, input, h('button', { type: 'submit', class: 'icon-btn', 'aria-label': t('search') }, icon('search'))), results);
    box.append(sbox);
  };
  await draw();

  async function readInfo(bid: string) { const { bookInfo } = await import('../sources/shamela'); return bookInfo(Number(bid)); }
}

/** The contents of a Shamela book as a tree: the branches the site folded are fetched and spliced in; a box
 *  finds a chapter by name; a chapter opens the book at its page. */
function chaptersList(d: SourceDetails, id: string, gone: () => boolean): HTMLElement {
  const [bookId] = id.split('#');
  const tree = h('div', { class: 'src-toc-tree' });
  const find = h('input', { type: 'search', class: 'src-search ext-find', placeholder: t('findChapter'), dir: 'auto' }) as HTMLInputElement;
  const count = h('small', { class: 'hint' }, '');
  const box = h('section', { class: 'src-chapters-box' }, h('h3', { class: 'section-title' }, t('contents'), ' ', count), find, tree);
  const openAt = async (page?: number) => {
    const { bookInfo } = await import('../sources/shamela');
    let book = (await db.allBooks()).find((b) => b.format === 'shamela' && b.remote?.id === bookId);
    if (!book) book = await addToLibrary(await bookInfo(Number(bookId)));
    if (page) setJump({ bookId: book.id, kind: 'anchor', id: `${book.id}-p${page}` });
    navigate(`/read/${book.id}`);
  };
  let entries: ShamelaToc[] = (d.chapters ?? []).map((c) => ({ title: c.title, page: c.page ?? 0, level: c.level }));
  const draw = (needle: string) => {
    tree.replaceChildren();
    const n = needle.trim();
    count.textContent = `(${localDigits(entries.length)})`;
    if (n) {
      const fold = (s: string) => s.normalize('NFKC').replace(/[ً-ٰٟـ]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
      const q = fold(n); const list = h('ul', { class: 'plain-list src-chapters' });
      for (const e of entries) if (fold(e.title).includes(q)) list.append(row(e));
      if (!list.children.length) list.append(h('li', { class: 'hint' }, t('noResults')));
      tree.append(list);
      return;
    }
    // Nested lists: the top level open, deeper branches folded behind a toggle.
    const build = (from: number, level: number): { ul: HTMLElement; next: number } => {
      const ul = h('ul', { class: 'plain-list src-chapters' + (level ? ' sub' : '') });
      let i = from;
      while (i < entries.length && entries[i].level >= level) {
        if (entries[i].level > level) { i++; continue; }
        const e = entries[i]; const li = row(e); i++;
        if (i < entries.length && entries[i].level > level) {
          const sub = build(i, entries[i].level); i = sub.next;
          const kids = sub.ul.querySelectorAll('li').length;
          const tg = h('button', { type: 'button', class: 'toc-toggle', 'aria-expanded': level < 1 ? 'true' : 'false', onclick: () => { const open = tg.getAttribute('aria-expanded') === 'true'; tg.setAttribute('aria-expanded', open ? 'false' : 'true'); sub.ul.hidden = open; tg.replaceChildren(icon(open ? 'chevronDown' : 'chevronUp'), h('small', null, localDigits(kids))); } }, icon(level < 1 ? 'chevronUp' : 'chevronDown'), h('small', null, localDigits(kids)));
          sub.ul.hidden = level >= 1;
          li.append(tg, sub.ul);
        }
        ul.append(li);
      }
      return { ul, next: i };
    };
    tree.append(build(0, Math.min(...entries.map((e) => e.level), 0)).ul);
  };
  const row = (e: ShamelaToc) => h('li', null,
    h('button', { type: 'button', onclick: () => void openAt(e.page).catch((x) => toast(describe(x), 'error')) }, h('span', { dir: 'auto' }, e.title), e.page ? h('span', { class: 'meta' }, localDigits(e.page)) : null));
  find.addEventListener('input', () => draw(find.value));
  draw('');
  // (Folded branches: fetched when the list is shown, so the contents are whole.)
  void (async () => {
    const { bookInfo } = await import('../sources/shamela');
    try {
      const info = await bookInfo(Number(bookId));
      if (!info.toc.some((e) => e.more) || gone()) return;
      const full = await expandToc(info.toc, () => !gone());
      if (gone()) return;
      entries = full; draw(find.value);
    } catch { /* the folded contents stay */ }
  })();
  return box;
}

/* ---------- errors ---------- */
/** Mihon's hint, for a check that keeps failing: an old Android System WebView fails the sites' checks. */
function oldWebView(): string {
  const ua = navigator.userAgent;
  if (!/Android/.test(ua) || !/; wv\)/.test(ua)) return '';
  const v = Number(/Chrome\/(\d+)/.exec(ua)?.[1] ?? 0);
  return v && v < 115 ? ` ${t('webviewOld', { v: String(v) })}` : '';
}
function describe(e: unknown): string {
  const err = e as SourceError;
  if (err instanceof SourceError) {
    if (err.kind === 'offline') return t('sourceOffline');
    if (err.kind === 'cloudflare') return t('sourceCloudflare') + oldWebView();
    if (err.kind === 'blocked') return t('sourceBlocked', { what: err.detail ? t('siteSaid', { title: err.detail }) : '' }) + oldWebView();
    if (err.kind === 'rate') return t('sourceRate');
    // (A sentence a source wrote for the reader — a folder refused, a page of its own — is said as it is.)
    const said = (/\s/.test(err.message) || /[\u3000-\u9fff\uac00-\ud7af]/.test(err.message)) && err.message.length > 8 && /[.!?…。！？]$/.test(err.message.trim());
    if (err.kind === 'auth') return said ? err.message : t('shamelaLinkNeeded');
    if (err.kind === 'cors') return t('sourceNeedsApp');
    if (err.kind === 'parse') return err.message === 'notRunnable' ? t('extNotRunnable') : err.message === 'noExtension' ? t('extGone') : said ? err.message : t('sourceParse');
    if (err.kind === 'http' && said) return err.message;
  }
  return String((e as Error)?.message ?? e);
}
/** The ways on from an error: a site's check opened for the reader ("Confirm I'm human"), its cookies cleared
 *  (a clearance gone stale), a sign-in, or simply trying again. */
function errorActions(e: unknown, site: () => Promise<string>, retry: () => void, folder?: string): HTMLElement[] {
  const err = e as SourceError;
  const kind = err instanceof SourceError ? err.kind : '';
  const out: HTMLElement[] = [];
  // (A web folder the site will not list, or lists as a page of its own: the folder opened on the site.)
  const onSite = folder && (kind === 'auth' || kind === 'parse' || kind === 'http') ? (err.detail && /^https?:/.test(err.detail) ? err.detail : folder) : undefined;
  if (kind === 'cloudflare') out.push(h('button', { type: 'button', class: 'btn primary', onclick: () => void site().then((u) => (u ? passChallenge(u) : undefined)).then(retry) }, icon('globe'), t('passCheck')));
  else if (onSite) out.push(h('button', { type: 'button', class: 'btn primary', onclick: () => void openSite(onSite) }, icon('globe'), t('openFolderOnSite')), h('button', { type: 'button', class: 'btn tonal', onclick: retry }, t('tryAgain')));
  else if (kind === 'auth') out.push(h('button', { type: 'button', class: 'btn primary', onclick: () => void link.connect().catch((x) => toast(describe(x), 'error')) }, icon('user'), t('signIn')));
  else out.push(h('button', { type: 'button', class: 'btn tonal', onclick: retry }, t('tryAgain')));
  // (When the check's own window will not do — it stays blank, or keeps asking — the site in the app's full
  // browser: the reader passes it there, as in any browser, and its cookies are the app's.)
  if (kind === 'cloudflare' || kind === 'blocked') out.push(h('button', { type: 'button', class: 'btn tonal', onclick: () => void site().then(async (u) => { if (!u) return; await openBrowser(u); await resetBrowser(u); window.dispatchEvent(new CustomEvent('kr:covers-retry')); retry(); }) }, icon('globe'), t('solveInBrowser')));
  if (kind === 'cloudflare' || kind === 'blocked') out.push(h('button', { type: 'button', class: 'btn text', onclick: () => void site().then((u) => (u ? forgetSite(u) : 0)).then(() => { toast(t('siteCookiesCleared'), 'info', 2500); retry(); }) }, t('clearSiteCookies')));
  return out;
}
function showError(box: HTMLElement, e: unknown, retry: () => void, src: Source, folder?: string): void {
  const el = h('div', { class: 'empty small' }, h('div', { class: 'glyph' }, icon('globe')), h('p', null, describe(e)));
  el.append(...errorActions(e, async () => src.site ?? '', retry, folder));
  box.replaceChildren(el);
}
export { describe as describeSourceError };
export type { Book };
