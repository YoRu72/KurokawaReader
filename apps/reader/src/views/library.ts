import { readPending, writePending, onPendingChanged } from '../sources/pending';
import { diagMark } from '../diag';
import { busyNow, onBusy } from '../busy';
import { h, icon, iconButton, toast, hideToast, clear, coverColors, openSheet, askText, confirmSheet, type IconName } from '../ui/dom';
import { onBack } from '../ui/backstack';
import { brandIcon } from '../ui/brandIcon';
import { onHoldOrContext } from '../ui/hold';
import { t, formatBytes, formatDate, countBooks, localDigits, getLang, countChapters, countVolumes, countPages, formatLabel, formatPercent, listSep, signed } from '../i18n';
import { tagLabel, tagIcon } from '../ui/tags';
import { partOf, seriesMap, type SeriesPart } from '../series';
import { langKeyOf, languagesOf, langLabel } from '../booklang';
import { searchFormOf, safeDecode } from '../formats/types';
import { namesSearchForm, matchedOther } from '../booktitles';
import { importFiles, listBooks, removeBooks, coverUrl, forgetCover, shareBooks, moveToFolder, deleteFolder, renameFolder } from '../library';
import { db, uid, stampAfter, FAV_TAG, TOREAD_TAG, type Book, type Folder, type TagDef } from '../db';
import { SUPPORTED_ACCEPT } from '../formats/detect';
import { navigate } from '../router';
import { readContentUri } from '../native';
import { getSettings, updateSettings, onSettingsChange } from '../settings';
import { FORMAT_GROUPS, groupOf, canScan, canScanWhole } from '../ui/scangroups';
import { pickDestination, type Destination } from '../ui/destination';
import { todayKey, liveStatsOf } from '../statscore';
import * as P from '../pins';

type Sort = 'title' | 'recent' | 'added' | 'author' | 'size' | 'rating' | 'progress' | 'length' | 'updated';
const natural = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** The delete dialog, once used (src/ui/deletebooks.ts, loaded then): the books it holds for «Undo» are left out. */
let deleting: typeof import('../ui/deletebooks') | null = null;
const heldBooks = (): Set<string> => deleting?.heldBooks() ?? new Set();
/** The library open: what an Undo or Redo of its actions (src/ui/undo.ts) draws again, whichever visit made them. */
let shown: { renderGrid: () => void; refresh: () => Promise<void> } | null = null;
const drawn = (): void => shown?.renderGrid();
const reread = (): void => void shown?.refresh();
/** Files handed to the installed app (PWA file handling). (Here, not in the view: the browser keeps the function given it
 *  for good, and with it the whole view it was made in.) */
let launchTaken = false;
function takeLaunchFiles(): void {
  const lq = (window as unknown as { launchQueue?: { setConsumer(fn: (p: { files: FileSystemFileHandle[] }) => void): void } }).launchQueue;
  if (!lq || launchTaken) return; launchTaken = true;
  lq.setConsumer(async (params) => {
    const files = await Promise.all(params.files.map((fh) => fh.getFile()));
    if (files.length) { const added = await importFiles(files); await shown?.refresh(); if (added.length) navigate(`/read/${added.map((b) => b.id).join(',')}`); }
  });
}

export function libraryView(): HTMLElement {
  let offPending: (() => void) | undefined, offDownloads: (() => void) | undefined, gone = false; const later: number[] = [];
  let books: Book[] = [];
  let query = '';
  // (The words asked for, in their search form — harakat, hamza and letter variants, accents and case aside;
  // each word must be found, in any order, in a book's title, author, file name, tags or series.)
  let queryWords: string[] = [];
  const searchKeys = new WeakMap<Book, { at: number; k: string }>();
  const keyOf = (b: Book) => { const had = searchKeys.get(b); if (had && had.at === (b.tagsAt ?? 0) + (b.namesAt ?? 0)) return had.k; const k = searchFormOf(`${namesSearchForm(b)} ${b.fileName} ${(b.tags ?? []).join(' ')} ${b.series?.name ?? ''} ${partOf(b)?.name ?? ''}`); searchKeys.set(b, { at: (b.tagsAt ?? 0) + (b.namesAt ?? 0), k }); return k; };
  let sort: Sort = (localStorage.getItem('kr.sort') as Sort) || 'title';
  let sortDesc = localStorage.getItem('kr.sortDesc') === '1';
  let folders: Folder[] = [];
  let tagDefs: TagDef[] = [];
  let activeFolder: string | null = localStorage.getItem('kr.folder') || null;
  // A series opened on the library page: its volumes alone, in order.
  let activeSeries: string | null = localStorage.getItem('kr.series') || null;
  let tagFilter: string | null = localStorage.getItem('kr.tag') || null;
  let selecting = false;
  const selected = new Set<string>();
  /** The view's element once made (its level marked on it: renderGrid). */
  let levelHost: HTMLElement | null = null;

  const input = h('input', { type: 'file', multiple: true, accept: SUPPORTED_ACCEPT, hidden: true }) as HTMLInputElement;
  input.addEventListener('change', async () => {
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (!files.length) return;
    // Ask where the books go (library / a folder / a new folder) whenever folders are in use.
    if (folders.length || books.length) {
      const d = await pickDestination(folders, activeFolder ? { kind: 'folder', id: activeFolder } : { kind: 'library' }, t('importBooks'));
      if (!d) return;
      await doImport(files, await resolveDestination(d));
    } else await doImport(files, null);
  });

  async function resolveDestination(d: Destination): Promise<string | null> {
    if (d.kind === 'folder') return d.id;
    if (d.kind === 'new') return createFolder(d.name);
    return null;
  }

  const search = h('input', { type: 'search', placeholder: t('searchLibrary'), 'aria-label': t('searchLibrary'), oninput: () => { clearTimeout(searchTimer); searchTimer = window.setTimeout(() => { query = search.value.trim().toLowerCase(); queryWords = query ? searchFormOf(query).split(/\s+/).filter(Boolean) : []; renderGrid(); }, 110); } }) as HTMLInputElement;
  // (The grid redrawn once typing pauses, not at every key: with a thousand books each redraw is tens of ms.)
  let searchTimer = 0;
  const SORTS: [Sort, string, IconName][] = [['title', t('sortTitleNum'), 'type'], ['recent', t('sortRecent'), 'clock'], ['added', t('sortAdded'), 'import'], ['author', t('sortAuthor'), 'info'], ['progress', t('sortProgress'), 'play'], ['length', t('sortLength'), 'file'], ['updated', t('sortUpdated'), 'bell'], ['size', t('sortSize'), 'books'], ['rating', t('sortRating'), 'heart']];
  // Books added since the library was last looked at carry a small «new» mark until opened.
  const lastVisit = Number(localStorage.getItem('kr.libraryVisit') ?? 0);
  localStorage.setItem('kr.libraryVisit', String(Date.now()));
  const sortLabel = h('span', null, SORTS.find((x) => x[0] === sort)?.[1] ?? '');
  const filterBtn = iconButton('filter', t('filters'), () => librarySheet('filter')); filterBtn.classList.add('tool-btn', 'filter-btn');
  const sortSel = h('button', { type: 'button', class: 'sort-btn', 'aria-label': t('sortBy'), onclick: () => librarySheet('sort') }, icon('sort'), sortLabel, icon('chevronDown'));

  const selectBtn = iconButton('check', t('select'), () => setSelecting(!selecting), { pressed: false });
  selectBtn.classList.add('tool-btn');
  const grid = h('div', { class: 'book-grid', role: 'list' });
  const resume = h('div', { class: 'resume-card', hidden: true });
  const chips = h('div', { class: 'folder-chips', role: 'tablist' });
  const tagChips = h('div', { class: 'format-chips tag-chips', role: 'group', 'aria-label': t('tags') });
  const fmtChips = h('div', { class: 'format-chips', role: 'group', 'aria-label': t('filterFormats') });
  const langChips = h('div', { class: 'format-chips lang-chips', role: 'group', 'aria-label': t('language'), hidden: true });
  const heroSub = h('div', { class: 'sub' });
  const heroGoal = h('div', { class: 'goal-line', hidden: true });
  const heroQuote = h('div', { class: 'quote-card', hidden: true });
  const hero = h('div', { class: 'library-hero' }, h('h1', { class: 'display' }, t('library')), heroSub, heroGoal, heroQuote);
  const convertBtn = iconButton('convert', t('convertFile'), () => void import('../ui/convert').then((m) => m.convertPicker(books, () => void pickFiles())));
  convertBtn.classList.add('tool-btn');
  const pdfToolsBtn = iconButton('file', t('pdfTools'), () => void import('../ui/pdftools').then((m) => m.pdfToolsSheet(books, undefined, () => void refresh())));
  pdfToolsBtn.classList.add('tool-btn');
  // Archives (the Tools app's engine, in the apps only): open one, see inside, extract — in place for ZIPs — or make a zip.
  const archivesBtn = iconButton('archive', t('archives'), () => void import('../ui/archives').then((m) => archivesMenu(m)));
  archivesBtn.classList.add('tool-btn'); archivesBtn.hidden = true;
  void import('../archives').then((m) => { archivesBtn.hidden = !m.canArchive(); });
  const archivesMenu = (m: typeof import('../ui/archives')) => { const sh = openSheet(t('archives'), t('close')); sh.body.append(h('p', { class: 'hint' }, t('archivesHint')), h('div', { class: 'dest-list' }, h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.openArchivePicker(); } }, icon('archive'), h('span', { class: 'name' }, t('openArchive'))), h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.createZipSheet(); } }, icon('plus'), h('span', { class: 'name' }, t('createZip'))))); };
  // Search across books: a word or phrase in many books at once.
  const randomBtn = iconButton('target', t('randomBook'), () => randomBook()); randomBtn.classList.add('tool-btn');
  const searchBooksBtn = iconButton('search', t('searchBooks'), () => void import('../ui/librarysearch').then((m) => m.librarySearchSheet(books, folders, activeFolder)));
  searchBooksBtn.classList.add('tool-btn');
  // Browse: books from the web (the Internet Archive, Shamela, web folders, extensions), a tap from the library.
  // The downloads, a button of their own: a count on it while some run.
  const downloadsBtn = iconButton('download', t('downloads'), () => void import('../ui/downloadsheet').then((m) => m.downloadsSheet())); downloadsBtn.classList.add('tool-btn', 'downloads-btn');
  { const count = h('span', { class: 'count', hidden: true }); downloadsBtn.append(count);
    // (At the start nothing runs yet — main.ts takes the kept ones up again a moment later —, so its 13 KB wait too.)
    later.push(window.setTimeout(() => void import('../downloads').then(({ downloadsNow, onDownloads }) => { if (gone) return; const refresh = () => { const n = downloadsNow().filter((d) => d.state === 'running').length; count.hidden = !n; count.textContent = localDigits(n); downloadsBtn.classList.toggle('busy', n > 0); }; refresh(); offDownloads = onDownloads(refresh); }), performance.now() < 4000 ? 2600 : 0)); }
  let markIncognito = (): void => undefined;
  const browseBtn = iconButton('globe', t('sources'), () => navigate('/sources')); browseBtn.classList.add('tool-btn', 'browse-btn');
  // (A red mark on the Browse button while something new waits at the sources — new chapters or volumes.)
  { const mark = h('span', { class: 'alert-mark', hidden: true, 'aria-hidden': 'true' }, '!'); browseBtn.append(mark);
    // (The count kept from the last time is shown at once; the sources themselves are asked a few seconds later, when
    // the update checks start anyway — their 100 KB not loaded just to draw the library.)
    const paintMark = () => { const c = readPending(); const n = c.chapters + c.series; mark.hidden = !n; browseBtn.title = n ? `${t('sources')} · ${t('updatesWaiting')}` : t('sources'); };
    paintMark();
    const off = onPendingChanged(() => { if (!browseBtn.isConnected) { off(); return; } paintMark(); }); offPending = off;
    later.push(window.setTimeout(() => { if (browseBtn.isConnected) void import('../sources/updates').then(async (m) => writePending(await m.pendingCounts())).catch(() => undefined); }, 4000)); }
  // On a computer the occasional tools fold into one named menu (each with its name), so the row is the search, the
  // order and a few buttons; a phone keeps them all as icons.
  const occasional = [searchBooksBtn, convertBtn, pdfToolsBtn, archivesBtn, randomBtn];
  occasional.forEach((b) => b.classList.add('pc-fold'));
  const moreTools = h('button', { type: 'button', class: 'tool-btn tool-more', title: t('moreTools'), 'aria-label': t('moreTools'), 'aria-haspopup': 'menu', onclick: (e: Event) => {
    const sh = openSheet(t('moreTools'), t('close'), { at: e });
    sh.body.append(h('div', { class: 'dest-list' }, ...occasional.filter((b) => !b.hidden).map((b) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); b.click(); } }, (b.querySelector('svg')?.cloneNode(true) as SVGElement) ?? null, h('span', { class: 'name' }, b.getAttribute('aria-label') ?? b.title)))));
  } }, icon('more'), h('span', null, t('moreTools')));
  const body = h('div', { class: 'library-body' },
    hero,
    h('div', { class: 'library-tools' }, search, sortSel, filterBtn, selectBtn, convertBtn, pdfToolsBtn, archivesBtn, searchBooksBtn, randomBtn, moreTools, downloadsBtn, browseBtn),
    chips,
    tagChips,
    fmtChips,
    langChips,
    resume,
    grid);

  const importTopBtn = iconButton('import', t('importBooks'), () => importMenu());
  const syncTopBtn = iconButton('cloud', t('sync'), () => void import('../ui/syncsheet').then((m) => m.syncSheet()));
  const topbar = h('header', { class: 'topbar' },
    h('div', { class: 'brand title' }, h('img', { src: brandIcon() || 'icons/icon.svg', alt: '', 'data-brand': '' }), h('span', { class: 'brand-name' }, t('appName'))),
    importTopBtn,
    syncTopBtn,
    iconButton('chart', t('readingStats'), () => void import('../ui/stats').then((m) => m.showStats())),
    // What was read and when, latest first (Mihon's History).
    (() => { const b = iconButton('clock', t('history'), () => void import('../ui/history').then((m) => m.historySheet())); b.classList.add('history-btn');
      // (Incognito on: a mark on the history button says what is read is not kept.)
      const mark = () => { const on = getSettings().incognito; b.classList.toggle('incognito', on); b.title = on ? `${t('history')} · ${t('incognito')}` : t('history'); };
      mark(); markIncognito = mark; return b; })(),
    iconButton('bookmark', t('allNotes'), () => navigate('/notes')),
    iconButton('settings', t('settings'), () => navigate('/settings')),
  );
  const fab = h('button', { class: 'fab', type: 'button', onclick: () => importMenu() }, icon('import'), h('span', null, t('importBooks')));
  const applyImportPlace = () => { const place = getSettings().importButton; importTopBtn.hidden = place !== 'top'; fab.hidden = selecting || place !== 'fab'; };
  const offSettings = onSettingsChange(() => { applyImportPlace(); renderChips(); markIncognito(); });

  /** Pick files, or scan a folder on the device. */
  /** Android: pick through the plugin so files can be linked with a lasting grant; elsewhere the plain file input. */
  async function pickFiles(): Promise<void> {
    const plugin = (window as unknown as { Capacitor?: { getPlatform?(): string; Plugins?: { Kurokawa?: { pickDocuments?(): Promise<{ files: { uri: string; name: string; size: number; mime?: string }[] }>; readDocument(o: { uri: string }): Promise<{ data: string }> } } } }).Capacitor;
    const k = plugin?.Plugins?.Kurokawa;
    if (plugin?.getPlatform?.() !== 'android' || !k?.pickDocuments) { input.click(); return; }
    let picked: { uri: string; name: string; size: number; mime?: string }[];
    try { picked = (await k.pickDocuments()).files; } catch { return; }
    if (!picked.length) return;
    const link = getSettings().importMode === 'link';
    const files: File[] = []; const unread: string[] = [];
    const reading = t('importing', { n: countBooks(picked.length) });
    toast(reading, 'info', 60000);
    for (const f of picked) {
      try {
        const file = await readContentUri(f.uri, f.name || 'document', f.mime || '') as File & { krSource?: { uri: string } };
        if (link) file.krSource = { uri: f.uri };
        files.push(file);
      } catch (err) { unread.push(t('importFailed', { name: `\u2068${f.name}\u2069`, error: String((err as Error)?.message ?? err) })); }
    }
    hideToast(reading);
    if (!files.length) { sayImported(0, unread); return; }
    if (folders.length || books.length) {
      const d = await pickDestination(folders, activeFolder ? { kind: 'folder', id: activeFolder } : { kind: 'library' }, t('importBooks'));
      if (!d) return;
      await doImport(files, await resolveDestination(d), unread);
    } else await doImport(files, activeFolder, unread);
  }
  function importMenu() {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(t('importBooks'), t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      s.body.append(h('ul', { class: 'plain-list' },
        h('li', null, h('button', { type: 'button', onclick: () => { s.close(); void pickFiles(); } }, icon('import'), t('importBooks'))),
        h('li', null, h('button', { type: 'button', onclick: () => { s.close(); void fromLink(); } }, icon('globe'), t('importFromLink'))),
        canScan() ? h('li', null, h('button', { type: 'button', onclick: () => { s.close(); openScan(); } }, icon('folder'), t('scanDevice'))) : null,
        h('li', null, h('button', { type: 'button', onclick: () => { s.close(); navigate('/sources'); } }, icon('globe'), t('sourcesMenu'))),
        h('li', null, h('button', { type: 'button', onclick: () => { s.close(); navigate('/catalog'); } }, icon('books'), t('catalogsMenu'))),
        canScan() ? h('li', null, h('button', { type: 'button', onclick: () => { s.close(); void removeMissing(); } }, icon('trash'), t('removeMissing'))) : null));
    });
  }
  /** A book from a link (a PDF or an EPUB on the web, as a download manager takes one from the clipboard): fetched
   *  through the downloads — in the background, with its progress — into the library. The clipboard's link, when
   *  it holds one, is offered. */
  async function fromLink(): Promise<void> {
    const { openSheet } = await import('../ui/dom');
    const sh = openSheet(t('importFromLink'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    const addr = h('input', { type: 'url', placeholder: 'https://…/book.epub', inputmode: 'url', autocapitalize: 'off', spellcheck: 'false', dir: 'ltr' }) as HTMLInputElement;
    const status = h('p', { class: 'hint' }, t('importFromLinkHint'));
    sh.body.append(h('label', { class: 'field' }, h('span', null, t('link')), addr), status);
    try { const clip = (await navigator.clipboard?.readText?.())?.trim(); if (clip && /^https?:\/\/\S+$/i.test(clip)) addr.value = clip; } catch { /* no leave */ }
    const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      let url = addr.value.trim(); if (!url) { addr.focus(); return; }
      if (!/^https?:\/\//i.test(url)) url = `https://${url}`;
      let u: URL; try { u = new URL(url); } catch { status.textContent = t('badLink'); return; }
      const name = safeDecode(u.pathname.split('/').pop() || '') || u.host;
      // (A novel's page, a Shamela book, an Archive item — not a file: opened in its source.)
      if (!/\.[a-z0-9]{2,5}$/i.test(u.pathname)) { const { targetOf } = await import('../sources/linkopen'); const to = await targetOf(url); if ('route' in to) { sh.close(); navigate(to.route); return; } }
      go.disabled = true; status.textContent = t('downloadStartedBg');
      const { startDownload } = await import('../downloads');
      sh.close();
      try { await startDownload({ url, name: /\.[a-z0-9]{2,5}$/i.test(name) ? name : `${name}.bin`, title: name.replace(/\.[a-z0-9]{2,5}$/i, ''), then: { srcId: 'link', itemId: url, title: name } }); toast(t('addedToLibrary')); await refresh(); }
      catch (e) { if (String((e as Error)?.message) !== 'cancelled') toast(String((e as Error)?.message ?? e), 'error', 6000); }
    } }, icon('download'), t('download')) as HTMLButtonElement;
    sh.actions.append(go);
    addr.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); go.click(); } });
    setTimeout(() => addr.focus(), 60);
  }
  /** Books whose linked files are gone from the device: listed, and removed when confirmed. */
  async function removeMissing(): Promise<void> {
    const gone: Book[] = [];
    for (const b of books) { if (!b.source) continue; try { const f = await db.getFile(b.id); if (!f) gone.push(b); } catch { gone.push(b); } }
    if (!gone.length) { toast(t('noMissing')); return; }
    if (!await confirmSheet({ title: t('removeMissing'), lines: [t('removeMissingConfirm', { n: localDigits(gone.length), list: gone.slice(0, 6).map((b) => b.title).join(listSep()) + (gone.length > 6 ? '…' : '') })], ok: t('delete') })) return;
    await removeBooks(gone.map((b) => b.id)); gone.forEach((b) => forgetCover(b.id));
    await refresh(); toast(t('removedMissing', { n: gone.length }));
  }
  /** Any book, chosen by chance (among the unread ones first). */
  function randomBook(): void {
    const pool = books.filter((b) => !isDone(b)); const list = pool.length ? pool : books;
    if (!list.length) return;
    const b = list[Math.floor(Math.random() * list.length)]; navigate(`/read/${b.id}`);
  }
  // (The scan's sheet and its code come when a scan is asked for: src/ui/scan.ts.)
  function openScan(auto = false) {
    void import('../ui/scan').then(({ openScanSheet }) => openScanSheet({
      folders, activeFolder, auto,
      existing: new Set(books.map((b) => `${b.fileName}:${b.size}`)),
      fallbackPick: () => void pickFiles(),
      onImport: async (files, dest) => { await doImport(files, await resolveDestination(dest)); },
    }));
  }
  /** The device's own shelf on the library page: the books lying in its Download folder (Android) or on it,
   *  browsed and opened from here — as Mihon's local source. */
  function deviceCard(): HTMLElement {
    const el = h('button', { class: 'book-card folder-card device-card', type: 'button', title: t('onDevice') },
      h('div', { class: 'cover folder' }, icon('download')),
      h('div', { class: 'book-meta' }, h('div', { class: 'bt' }, t('onDevice')), h('div', { class: 'ba' }, t('onDeviceHint'))));
    el.addEventListener('click', () => openScan(true));
    return el;
  }

  const selBar = h('div', { class: 'selection-bar', hidden: true });
  const onCommand = (e: Event) => { const c = (e as CustomEvent<string>).detail; if (!root.isConnected) return; if (c === 'import') void pickFiles(); else if (c === 'scan') openScan(); };
  document.addEventListener('kr:command', onCommand);
  const root = h('div', { class: 'view library-view' }, topbar, body, selBar, fab, input);
  levelHost = root;
  // The PC's navigation rail asks for an import or a search across books.
  const onAsk = (e: Event) => {
    if (!root.isConnected) { window.removeEventListener('kr:library', onAsk); return; }
    const what = (e as CustomEvent<string>).detail;
    if (what === 'import') importMenu(); else if (what === 'search') searchBooksBtn.click();
  };
  window.addEventListener('kr:library', onAsk);
  const FINE_POINTER = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const endDrag = () => root.classList.remove('dragging-book');
  for (const ev of ['dragend', 'drop', 'pointerup', 'touchend', 'touchcancel'] as const) document.addEventListener(ev, endDrag, { passive: true });

  // Back (Android's gesture or button, a mouse's back button, Alt+←), one level up each time — the rule of
  // src/native.ts and src/ui/backstack.ts, inside the library: the books selected let go; the search emptied and put
  // away; out of a series (to the folder or the page it was opened on); out of a folder; out of a tag or a saved shelf
  // entered as a place — each back to the main page where it was scrolled. Only on the main page, nothing of these,
  // does Back go on (to the app's "press again to leave", or leaving it).
  const offBack = onBack(() => {
    if (!root.isConnected) { offBack(); return false; }
    if (selecting) { setSelecting(false); renderSelBar(); return true; }
    if (query || search.value) { clearTimeout(searchTimer); search.value = ''; query = ''; queryWords = []; search.blur(); renderGrid(); return true; }
    if (document.activeElement === search) { search.blur(); return true; }
    if (activeSeries) { openSeriesHere(null); return true; }
    if (activeFolder) { openFolder(null); return true; }
    if (tagFilter || onSavedShelf()) { if (onSavedShelf()) updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); setTagFilter(null); return true; }
    return false;
  });

  /* The places inside the library — a folder, a series, a tag (a saved shelf) — each a level of its own: where the
   * list was scrolled is kept for the level left and given back on coming back to it (a level entered anew starts at
   * its top). The level is also on the view's element (data-level), for Back's check that a press changed something. */
  const levelKey = () => `${activeFolder ?? ''}|${activeSeries ?? ''}|${tagFilter ?? ''}`;
  const levelScroll = new Map<string, number>();
  function moveLevel(change: () => void): void {
    levelScroll.set(levelKey(), body.scrollTop);
    change();
    const top = levelScroll.get(levelKey()) ?? 0;
    // (The grid comes in batches: scrolled again as it grows, until it is there or a touch comes.)
    let tries = 0; let stop = false;
    body.addEventListener('touchstart', () => { stop = true; }, { once: true, passive: true });
    const put = () => { if (stop || !body.isConnected) return; body.scrollTop = top; if (Math.abs(body.scrollTop - top) > 1 && ++tries < 30) window.setTimeout(put, 50); };
    put(); requestAnimationFrame(put);
  }
  function openFolder(id: string | null): void {
    moveLevel(() => { activeFolder = id; if (id) localStorage.setItem('kr.folder', id); else localStorage.removeItem('kr.folder'); renderChips(); renderGrid(); });
  }
  function openSeriesHere(key: string | null): void {
    moveLevel(() => { activeSeries = key; if (key) localStorage.setItem('kr.series', key); else localStorage.removeItem('kr.series'); renderGrid(); });
  }
  /** A saved shelf (src/views/library.ts shelves: formats, statuses and a tag kept under a name) is the one in force. */
  function onSavedShelf(): boolean { return !!savedShelfNow(); }

  /* ---------- Pins (src/pins.ts): a book, a folder or a series first in its PLACE, in the order the reader gives ---------- */
  // The place is the innermost level Back would leave (a folder, else a tag or a saved shelf, else the main page); a
  // series' own volumes keep their order and a search lists by relevance: no place there (format and status filters
  // keep the pinned first among what they let through). Long hold (a book: choosing, the bar's Pin second; a folder or
  // a series: its menu, Pin first), right-click, P on a computer; «Move pin earlier / later» to reorder.
  /** (The saved shelf in force, if one is.) */
  function savedShelfNow(): { id: string } | undefined {
    const s0 = getSettings(); const f = s0.formatFilter ?? [], st = s0.statusFilter ?? [], lg = [...langFilter()];
    const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));
    return (f.length || st.length || lg.length) ? (s0.shelves ?? []).find((sh) => same(sh.formats, f) && same(sh.statuses, st) && same(sh.languages ?? [], lg) && (sh.tag ?? null) === (tagFilter ?? null)) : undefined;
  }
  function pinPlace(): string | null {
    if (activeSeries || queryWords.length) return null;
    if (activeFolder) return P.placeFolder(activeFolder);
    const shelf = savedShelfNow(); if (shelf) return P.placeShelf(shelf.id);
    if (tagFilter) return P.placeTag(tagFilter);
    return P.placeMain;
  }
  /** Series shown as one card in the grid last drawn: key → its volumes' ids (a whole series chosen pins the series). */
  let shownGroups = new Map<string, string[]>();
  const pinnedHere = (item: string, place = pinPlace()) => !!place && P.pinnedIn(place).includes(item);
  /** The chosen books as pin items: a series whose every volume shown is chosen, as the series. */
  function selectionItems(): string[] {
    const ids = new Set(selected); const out: string[] = [];
    for (const [key, vols] of shownGroups) if (vols.length && vols.every((id) => ids.has(id))) { out.push(P.pinSeries(key)); vols.forEach((id) => ids.delete(id)); }
    for (const b of sorted()) if (ids.has(b.id)) out.push(P.pinBook(b.id));
    return out;
  }
  /* Pins pinned, unpinned and moved, books deleted (held), books moved between folders: each offered for «Undo» by
   * src/ui/undo.ts offerUndo — the snackbar, and on a computer Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y in the library. The
   * pin actions themselves: src/ui/pinmenu.ts, loaded when first used. */
  const pinMenu = () => import('../ui/pinmenu');
  const togglePins = (items: string[], place = pinPlace()) => pinMenu().then((m) => m.togglePins(items, place, drawn));
  const moveOnePin = (item: string, delta: number, place = pinPlace()) => pinMenu().then((m) => m.moveOnePin(item, delta, place, drawn));
  /** Books deleted from the library through the dialog (held for «Undo» unless their files went too). */
  async function askDelete(list: Book[]): Promise<boolean> {
    const m = deleting = await import('../ui/deletebooks');
    return m.deleteBooksDialog(list, async (ids) => { await removeBooks(ids); ids.forEach(forgetCover); }, { changed: reread });
  }
  /** The pin's actions for what is chosen: Pin / Unpin, and — one pinned item among several — move it earlier or later. */
  function pinActs(): { pin: Act[]; move: Act[] } {
    const place = pinPlace(); if (!place) return { pin: [], move: [] };
    const items = selectionItems(); const list = P.pinnedIn(place);
    const all = items.length > 0 && items.every((x) => list.includes(x));
    const pin: Act[] = [[all ? 'pinOff' : 'pin', all ? t('unpin') : t('pin'), () => void togglePins(items, place).then(() => setSelecting(false))]];
    const move: Act[] = [];
    if (items.length === 1 && all && list.length > 1) {
      const i = list.indexOf(items[0]);
      if (i > 0) move.push(['chevronUp', t('pinEarlier'), () => void moveOnePin(items[0], -1, place)]);
      if (i < list.length - 1) move.push(['chevronDown', t('pinLater'), () => void moveOnePin(items[0], 1, place)]);
    }
    return { pin, move };
  }
  /** The small mark on a pinned card (named for screen readers; beside the format badge, never over it). */
  const pinMark = () => h('span', { class: 'badge pin-mark', role: 'img', 'aria-label': t('pinnedHere'), title: t('pinnedHere') }, icon('pin'));
  /* ---------- (end of pins) ---------- */

  function setSelecting(v: boolean) {
    // (Chosen anew too: a book whose menu was opened — bookMenu — is not already among the chosen.)
    if (!v || !selecting) selected.clear();
    selecting = v;
    selectBtn.setAttribute('aria-pressed', String(v));
    renderGrid();
  }

  /** What can be done with the chosen books, in order (the selection bar's, and a computer's right-click menu's). */
  type Act = [IconName, string, () => void, string?];
  function bookActions(): Act[] {
    const n = selected.size;
    const one = () => books.find((x) => x.id === [...selected][0]);
    const pins = pinActs();
    return [
      ['books', n > 1 ? t('openTogether') : t('open'), () => { const ids = sorted().filter((b) => selected.has(b.id)).map((b) => b.id); navigate(`/read/${ids.join(',')}`); }, 'primary'],
      ...pins.pin,
      ...(n > 1 ? [['sort', t('readInOrder'), () => { const ids = sorted().filter((b) => selected.has(b.id)).map((b) => b.id); void import('../ui/queue').then((m) => m.queueSheet(ids, { start: true })); }] as Act] : []),
      ['heart', t('favorite'), () => void Promise.all([...selected].map((id) => setTag([id], FAV_TAG, true))).then(() => { setSelecting(false); return refresh(); })],
      ['clock', t('toRead'), () => void Promise.all([...selected].map((id) => setTag([id], TOREAD_TAG, true))).then(() => { setSelecting(false); return refresh(); })],
      ['check', t('markDone'), () => void setDone([...selected], true).then(() => setSelecting(false))],
      ['tag', t('tags'), () => tagsSheet([...selected])],
      // (Several chosen: their author and series set at once — src/ui/bulkdetails.ts, in the order they were chosen.)
      ...(n > 1 ? [['info', t('editDetails'), () => { const list = [...selected].map((id) => books.find((x) => x.id === id)).filter((x): x is Book => !!x); void import('../ui/bulkdetails').then((m) => m.bulkDetailsSheet(list, reread, () => setSelecting(false), list.some((b) => seriesNow().has(b.id)))); }] as Act] : []),
      ...(n === 1 ? [['info', t('details'), () => { const b = one(); if (b) showDetails(b); }] as Act, ['note', t('reviewBook'), () => { const b = one(); if (b) void import('../ui/review').then((m) => m.reviewSheet(b, () => renderGrid())); }] as Act] : []),
      ['convert', t('convertFile'), () => { if (n === 1) { const b = one(); if (b) void import('../ui/convert').then((m) => m.convertSheet(b, () => void refresh())); } else { const list = books.filter((x) => selected.has(x.id)); void import('../ui/convert').then((m) => m.convertManySheet(list, () => void refresh())); } }],
      ['folder', t('moveToFolder'), () => moveSheet([...selected])],
      ['external', t('shareFile'), () => void shareBooks([...selected])],
      ...pins.move,
      ['trash', t('delete'), async () => {
        // (Asked in the app's own dialog — how many, that it cannot be undone, and the originals outside the app:
        // src/ui/deletebooks.ts.)
        if (!(await askDelete(books.filter((b) => selected.has(b.id))))) return;
        setSelecting(false);
        await refresh();
      }, 'danger'],
    ];
  }
  /** A computer's menu for one book (right-clicked): what the selection bar offers, at the pointer. */
  function bookMenu(book: Book, at: Event): void {
    selected.clear(); selected.add(book.id); let acted = false;
    const sh = openSheet(book.title, t('close'), { at });
    // (Closed without a choice: nothing stays chosen.)
    const mo = new MutationObserver(() => { if (sh.el.isConnected) return; mo.disconnect(); if (!acted && !selecting) selected.clear(); }); mo.observe(document.body, { childList: true });
    const acts = bookActions();
    const rows = acts.filter(([, , , cls]) => cls !== 'danger').map(([ic, label, fn]) => h('button', { type: 'button', class: 'dest-row', onclick: () => { acted = true; sh.close(); fn(); } }, icon(ic), h('span', { class: 'name' }, label), ic === 'pin' || ic === 'pinOff' ? h('span', { class: 'key-cap', dir: 'ltr', 'aria-hidden': 'true' }, 'P') : null));
    sh.body.append(h('div', { class: 'dest-list' }, ...rows));
    for (const [ic, label, fn] of acts.filter(([, , , cls]) => cls === 'danger')) sh.actions.append(h('button', { type: 'button', class: 'btn tonal danger', onclick: () => { acted = true; sh.close(); fn(); } }, icon(ic), label));
  }
  const allShown = (shown: Book[]) => shown.length > 0 && shown.every((b) => selected.has(b.id));
  function renderSelBar() {
    clear(selBar);
    selBar.hidden = !selecting;
    if (!selecting) return;
    const n = selected.size;
    const act = (name: IconName, label: string, onclick: () => void, cls = '') => h('button', { class: 'sel-act' + (cls ? ' ' + cls : ''), type: 'button', disabled: n === 0, 'aria-label': label, title: label, onclick }, icon(name), h('span', null, label));
    selBar.append(
      h('div', { class: 'sel-head' },
        h('span', { class: 'sel-count' }, t('selectedCount', { n })),
        // (All of what is listed now — a folder's, a tag's, a search's books — never the books the view hides.)
        h('button', { class: 'btn small', type: 'button', onclick: () => { const shown = sorted(); if (allShown(shown)) selected.clear(); else shown.forEach((b) => selected.add(b.id)); renderGrid(); } }, allShown(sorted()) && n ? t('selectNone') : t('selectAll')),
        h('span', { class: 'spacer' }),
        iconButton('close', t('close'), () => setSelecting(false))),
      h('div', { class: 'sel-actions' }, ...actions()),
    );
    // Every action, in order; a phone shows the first few as icons and folds the rest behind «More», so no
    // label is ever cut to a letter. A wide screen has room for them all.
    function actions(): (HTMLElement | null)[] {
      const list = bookActions();
      const wide = window.matchMedia('(min-width: 720px)').matches;
      // (A wide screen shows as many as fit beside the count — the rest behind «More», never off the edge.)
      const room = wide ? Math.max(4, Math.floor(((root.clientWidth || window.innerWidth) - 24 - 330) / 118)) : 4;
      if (wide && list.length <= room) return list.map(([ic, label, fn, cls]) => act(ic, label, fn, cls));
      const shown = list.slice(0, wide ? room - 1 : 4), rest = list.slice(shown.length);
      const more = act('more', t('more'), () => {
        const sh = openSheet(t('selectedCount', { n }), t('close'), { stack: true });
        sh.body.style.fontFamily = 'var(--font-ui)';
        sh.body.append(h('div', { class: 'dest-list' }, ...rest.map(([ic, label, fn, cls]) => h('button', { type: 'button', class: 'dest-row' + (cls ? ' ' + cls : ''), onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'name' }, label)))));
      });
      return [...shown.map(([ic, label, fn, cls]) => act(ic, label, fn, cls)), more];
    }
  }

  /** Each book's series, told with the whole library in sight (src/series.ts); the same through one drawing of the shelf. */
  let seriesHeld: Map<string, SeriesPart> | null = null;
  function seriesNow(): Map<string, SeriesPart> { if (!seriesHeld) { seriesHeld = seriesMap(books); queueMicrotask(() => { seriesHeld = null; }); } return seriesHeld; }
  function sorted(): Book[] {
    const cards = getSettings().libraryView === 'cards';
    const fmt = new Set(getSettings().formatFilter);
    const st = new Set(getSettings().statusFilter);
    const lg = langFilter();
    const list = books.filter((b) => {
      if (fmt.size && !fmt.has(groupOf(b.format))) return false;
      if (st.size && !st.has(statusOf(b))) return false;
      if (lg.size && !lg.has(langKeyOf(b))) return false;
      if (tagFilter && !(b.tags ?? []).includes(tagFilter)) return false;
      const inFolder = activeSeries ? true : activeFolder ? b.folderId === activeFolder : (cards && !query ? !b.folderId || !folders.some((f) => f.id === b.folderId) : true);
      if (!inFolder) return false;
      if (!queryWords.length) return true;
      const k = keyOf(b); return queryWords.every((w) => k.includes(w));
    });
    if (activeSeries) { const of = seriesNow(); const vols = list.filter((b) => of.get(b.id)?.key === activeSeries); return vols.sort((a, b) => (of.get(a.id)!.index - of.get(b.id)!.index) || natural.compare(a.title, b.title)); }
    const by: Record<Sort, (a: Book, b: Book) => number> = {
      recent: (a, b) => (b.lastOpenedAt ?? b.addedAt) - (a.lastOpenedAt ?? a.addedAt),
      added: (a, b) => b.addedAt - a.addedAt,
      title: (a, b) => natural.compare(a.title, b.title),
      author: (a, b) => natural.compare(a.author ?? '￿', b.author ?? '￿') || natural.compare(a.title, b.title),
      size: (a, b) => b.size - a.size,
      rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || natural.compare(a.title, b.title),
      progress: (a, b) => (b.progress?.pct ?? 0) - (a.progress?.pct ?? 0) || natural.compare(a.title, b.title),
      length: (a, b) => (b.pageCount ?? b.chapters ?? 0) - (a.pageCount ?? a.chapters ?? 0) || b.size - a.size,
      updated: (a, b) => (b.remote?.checkedAt ?? b.addedAt) - (a.remote?.checkedAt ?? a.addedAt),
    };
    list.sort(by[sort]);
    return sortDesc ? list.reverse() : list;
  }

  function folderCard(f: Folder): HTMLElement {
    const inside = books.filter((b) => b.folderId === f.id);
    const covers = inside.slice(0, 4).map((b) => coverUrl(b));
    const pinned = pinnedHere(P.pinFolder(f.id), P.placeMain);
    const el = h('button', { class: 'book-card folder-card', type: 'button', title: f.name, dataset: { folder: f.id, ...(pinned ? { pinned: '1' } : {}) } },
      h('div', { class: 'cover folder' }, h('div', { class: 'stack' }, ...covers.map((u, i) => u ? h('img', { src: u, alt: '' }) : h('div', { class: 'ph', style: { background: coverColors(inside[i].title)[0] } }))), icon('folder'), pinned ? h('span', { class: 'badges' }, pinMark()) : null),
      h('div', { class: 'book-meta' }, h('div', { class: 'bt', dir: 'auto' }, f.name), h('div', { class: 'ba' }, t('booksInFolder', { n: inside.length }))));
    el.addEventListener('click', () => openFolder(f.id));
    // (A hold or a right-click: its menu — Pin first. ui/tags onHoldOrContext: the click of letting go is the hold's.)
    onHoldOrContext(el, () => folderSheet(f.id));
    el.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/kr-book')) { e.preventDefault(); el.classList.add('drop'); } });
    el.addEventListener('dragleave', () => el.classList.remove('drop'));
    el.addEventListener('drop', async (e) => { e.preventDefault(); el.classList.remove('drop'); const ids = (e.dataTransfer?.getData('text/kr-book') ?? '').split(',').filter(Boolean); await moveBooks(ids, f.id); });
    return el;
  }

  /** A series on the library page: one card for its volumes (as Mihon shows a title once, whatever its
   *  chapters), opening the series' own page in the library. */
  function seriesCard(name: string, key: string, vols: Book[]): HTMLElement {
    const covers = vols.slice(0, 4).map((b) => coverUrl(b));
    const read = vols.filter((b) => isDone(b)).length;
    const unread = vols.filter((b) => !isDone(b));
    const next = unread.find((b) => (b.progress?.pct ?? 0) > 0) ?? unread[0];
    const [c1, c2] = coverColors(name);
    const pinned = pinnedHere(P.pinSeries(key));
    const el = h('button', { class: 'book-card series-card', type: 'button', title: name, dataset: { series: key, ...(pinned ? { pinned: '1' } : {}) } },
      h('div', { class: 'cover folder series' }, h('div', { class: 'stack' }, ...covers.map((u, i) => u ? h('img', { src: u, alt: '' }) : h('div', { class: 'ph', style: { background: coverColors(vols[i].title)[0] } }))),
        h('span', { class: 'badges' }, pinned ? pinMark() : null, vols.some((b) => b.remote?.newChapters) ? h('span', { class: 'badge alert' }, '!') : null),
        h('span', { class: 'badge count' }, localDigits(vols.length)),
        selecting ? h('div', { class: 'check' }, icon('check')) : null),
      h('div', { class: 'book-meta' }, h('div', { class: 'bt', dir: 'auto' }, name), h('div', { class: 'ba' }, t('seriesCardVolumes', { n: countVolumes(vols.length), read: localDigits(read) }))));
    (el.querySelector('.stack') as HTMLElement).style.setProperty('--c1', c1); (el.querySelector('.stack') as HTMLElement).style.setProperty('--c2', c2);
    // (A series from a source opens as it shows there — its volumes with their covers and contents, a download
    // beside each one not yet fetched, all of them with one button — as Mihon opens a title on its source page;
    // the volumes alone otherwise.)
    const from = vols.find((b) => b.series?.source && b.series.shelf !== undefined)?.series;
    const openSeries = () => { if (from?.source) navigate(`/sources/${from.source}?shelf=${encodeURIComponent(from.shelf ?? '')}`); else openSeriesHere(key); };
    el.addEventListener('click', () => {
      if (selecting) { const all = vols.every((b) => selected.has(b.id)); for (const b of vols) { if (all) selected.delete(b.id); else selected.add(b.id); } renderGrid(); return; }
      openSeries();
    });
    onHoldOrContext(el, async () => {
      const { pinRows } = await pinMenu();
      const sh = openSheet(name, t('close'));
      sh.body.style.fontFamily = 'var(--font-ui)';
      sh.body.append(h('p', { class: 'src' }, t('seriesCardVolumes', { n: countVolumes(vols.length), read: localDigits(read) })));
      sh.body.append(h('div', { class: 'dest-list' },
        ...pinRows(P.pinSeries(key), pinPlace(), () => sh.close(), drawn),
        next ? h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); navigate(`/read/${next.id}`); } }, icon('play'), h('span', { class: 'name' }, `${t('continueReading')} · `, h('bdi', null, next.title))) : null,
        h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); openSeriesHere(key); } }, icon('books'), h('span', { class: 'name' }, t('seriesVolumes'))),
        from?.source ? h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); openSeries(); } }, icon('globe'), h('span', { class: 'name' }, t('seriesInSource'))) : null,
        h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); setSelecting(true); for (const b of vols) selected.add(b.id); renderGrid(); } }, icon('check'), h('span', { class: 'name' }, t('select')))));
    });
    return el;
  }

  /** The book a hold has just chosen (its lifting's click is not a tap). */
  let heldBook = '';
  function card(book: Book): HTMLElement {
    const url = coverUrl(book);
    const [c1, c2] = coverColors(book.title);
    const pct = Math.round((book.progress?.pct ?? 0) * 100); const done = isDone(book);
    const doneAt = getSettings().doneMark;
    // The mark: how far the book is read, and «read» once it is (the one takes the other's place).
    const isNew = book.addedAt > lastVisit && !book.lastOpenedAt;
    const doneBadge = done && getSettings().showDone ? h('span', { class: `badge done at-${doneAt}` }, icon('check'), t('doneBadge')) : !done && pct > 0 && getSettings().showProgress ? h('span', { class: `badge done pct at-${doneAt}` }, formatPercent(pct)) : null;
    const cover = h('div', { class: 'cover' + (!url && doneBadge && doneAt === 'below' ? ' mark-below' : '') },
      url ? h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async' }) : h('div', { class: 'gen', style: { '--c1': c1, '--c2': c2 } as unknown as Record<string, string> }, h('div', { class: 't', dir: 'auto' }, book.title), h('div', { class: 'a', dir: 'auto' }, book.author ?? '')),
      h('span', { class: 'badges' }, pinnedHere(P.pinBook(book.id)) ? pinMark() : null, book.remote?.newChapters ? h('span', { class: 'badge alert', title: countChapters(book.remote.newChapters) }, '!', h('small', null, localDigits(book.remote.newChapters))) : null, h('span', { class: 'badge' }, formatLabel(book.format)), book.remote?.online ? h('span', { class: 'badge online', title: t('onlineBook') }, icon('cloud')) : null, doneBadge && doneAt === 'beside' ? doneBadge : null, isNew ? h('span', { class: 'badge new' }, t('newBadge')) : null),
      (book.tags ?? []).includes(FAV_TAG) ? h('span', { class: 'badge fav', 'aria-label': t('favorites') }, icon('heartFill')) : null,
      doneBadge && doneAt !== 'beside' ? doneBadge : null,
      !done && pct > 0 && getSettings().showProgress ? h('div', { class: 'progress', 'aria-label': formatPercent(pct) }, h('i', { style: { width: `${pct}%` } })) : null,
      selecting ? h('div', { class: 'check' }, icon('check')) : null,
    );
    (cover.querySelector('.gen') as HTMLElement | null)?.style.setProperty('--c1', c1);
    (cover.querySelector('.gen') as HTMLElement | null)?.style.setProperty('--c2', c2);
    const el = h('button', { class: 'book-card', role: 'listitem', type: 'button', dataset: { book: book.id, ...(pinnedHere(P.pinBook(book.id)) ? { pinned: '1' } : {}) }, 'aria-selected': String(selecting && selected.has(book.id)), title: `${book.title}${book.author ? ' — ' + book.author : ''}` },
      cover,
      h('div', { class: 'book-meta' }, h('div', { class: 'bt', dir: 'auto' }, book.title), (() => { const o = queryWords.length ? matchedOther(book, queryWords) : null; return o ? h('small', { class: 'lib-also', dir: 'auto' }, t('alsoTitle', { x: `\u2068${o}\u2069` })) : null; })(), h('div', { class: 'ba', dir: 'auto' }, book.author ?? (book.pageCount ? countPages(book.pageCount) : formatBytes(book.size))), book.rating ? h('div', { class: 'stars-badge', 'aria-label': `${book.rating}/5` }, '★'.repeat(book.rating) + '☆'.repeat(5 - book.rating)) : null),
    );
    // Mouse-only: on touch screens a long press is the folder menu, and a WebView
    // drag that never ends used to leave every chip with a dashed drop outline.
    if (FINE_POINTER) {
      el.draggable = true;
      el.addEventListener('dragstart', (e) => { e.dataTransfer?.setData('text/kr-book', selecting && selected.has(book.id) ? [...selected].join(',') : book.id); e.dataTransfer!.effectAllowed = 'move'; root.classList.add('dragging-book'); });
      el.addEventListener('dragend', endDrag);
    }
    let pressTimer: number | undefined;
    // (A hold that chose the book: the click its lifting may bring — a WebView that sends no «contextmenu» — let go.)
    // (Kept by the view, not the card: choosing draws the grid again, and the click comes to the new card.)
    el.addEventListener('pointerdown', () => { heldBook = ''; pressTimer = window.setTimeout(() => { if (!selecting) { heldBook = book.id; setSelecting(true); selected.add(book.id); renderGrid(); } }, 520); });
    const cancel = () => window.clearTimeout(pressTimer);
    el.addEventListener('pointerup', cancel); el.addEventListener('pointerleave', cancel); el.addEventListener('pointercancel', cancel);
    // Right-click: on a computer the book's menu at the pointer (the selection bar's actions, for this one book); while
    // choosing — or on a touch screen — it chooses the book like a hold does.
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (!selecting && document.documentElement.classList.contains('pc')) { bookMenu(book, e); return; }
      if (!selecting) { setSelecting(true); } selected.add(book.id); renderGrid();
    });
    el.addEventListener('click', (e) => {
      if (heldBook === book.id) { heldBook = ''; return; }
      // (Ctrl/⌘ + click on a computer: pick several without entering selection first.)
      if (!selecting && (e.ctrlKey || e.metaKey)) { setSelecting(true); selected.add(book.id); renderGrid(); return; }
      if (selecting) {
        if (selected.has(book.id)) selected.delete(book.id); else selected.add(book.id);
        el.setAttribute('aria-selected', String(selected.has(book.id)));
        renderSelBar();
      } else void import('./book').then((m) => navigate(m.wantsBookPage(book) ? `/book/${book.id}` : `/read/${book.id}`));
    });
    return el;
  }

  function showDetails(book: Book) {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(book.title, t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      s.body.style.fontSize = '14px';
      const rows: [string, string][] = [
        [t('sortAuthor'), book.author ?? t('unknownAuthor')],
        [t('format'), `${formatLabel(book.format)} · ${book.fileName}`],
        [t('size'), formatBytes(book.size)],
        [t('added'), formatDate(book.addedAt)],
        [t('lastOpened'), formatDate(book.lastOpenedAt)],
        [t('progress'), isDone(book) ? t('doneBadge') : formatPercent(Math.round((book.progress?.pct ?? 0) * 100))],
      ];
      if (book.madeFrom) rows.push([t('archMadeFrom'), book.madeFrom]);
      if (book.pageCount) rows.push([t('pages'), localDigits(book.pageCount)]);
      if (book.tags?.length) rows.push([t('tags'), book.tags.map((x) => `\u2068${tagLabel(x)}\u2069`).join(' · ')]);
      s.el.classList.add('details-sheet');
      s.body.append(h('table', { class: 'details-table', style: { borderCollapse: 'collapse' } }, ...rows.map(([k, v]) => h('tr', null, h('td', { style: { color: 'var(--text-dim)', padding: '4px 0', paddingInlineEnd: '12px', whiteSpace: 'nowrap', verticalAlign: 'top' } }, k), h('td', { dir: 'auto', style: { padding: '4px 0' } }, v)))));
      // The reader's own stars (tap a star again to take the rating away).
      const stars = h('div', { class: 'stars', role: 'radiogroup', 'aria-label': t('rating') });
      const paint = () => { stars.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', { type: 'button', class: 'star' + ((book.rating ?? 0) >= n ? ' on' : ''), 'aria-label': `${n}`, onclick: async () => { const v = book.rating === n ? undefined : n; const at = Date.now(); await db.updateBook(book.id, (b) => { if (v) b.rating = v; else delete b.rating; b.ratingAt = at; }); if (v) book.rating = v; else delete book.rating; book.ratingAt = at; paint(); renderGrid(); void import('../ui/track').then((m) => m.pushStars(book, v ?? 0)); } }, '★'))); };
      paint();
      s.body.append(h('div', { class: 'row', style: { display: 'flex', alignItems: 'center', gap: '10px', marginTop: '8px' } }, h('span', { style: { color: 'var(--text-dim)' } }, t('rating')), stars));
      if (book.review) s.body.append(h('p', { class: 'review-quote', dir: 'auto' }, book.review));
      // (What can be done with the book follows its facts, two to a row, and scrolls with them; only «Open» stays below.)
      const acts = h('div', { class: 'details-acts acts-even' });
      acts.append(
        (() => { const isFav = (book.tags ?? []).includes(FAV_TAG); return h('button', { class: 'btn small' + (isFav ? ' tonal' : ''), onclick: async () => { await setTag([book.id], FAV_TAG, !isFav); s.close(); await refresh(); toast(isFav ? t('removedFromFavorites') : t('addedToFavorites')); } }, icon(isFav ? 'heartFill' : 'heart'), isFav ? t('unfavorite') : t('favorite')); })(),
        (() => { const on = (book.tags ?? []).includes(TOREAD_TAG); return h('button', { class: 'btn small' + (on ? ' tonal' : ''), onclick: async () => { await setTag([book.id], TOREAD_TAG, !on); s.close(); await refresh(); toast(on ? t('removedFromToRead') : t('addedToToRead')); } }, icon('clock'), on ? t('notToRead') : t('toRead')); })(),
        (() => { const d = isDone(book); return h('button', { class: 'btn small' + (d ? ' tonal' : ''), onclick: async () => { await setDone([book.id], !d); s.close(); toast(d ? t('markedNotDone') : t('markedDone')); } }, icon(d ? 'undo' : 'check'), d ? t('markNotDone') : t('markDone')); })(),
        h('button', { class: 'btn small', onclick: () => { void import('../ui/review').then((m) => m.reviewSheet(book, () => { renderGrid(); paint(); })); } }, icon('note'), t('reviewBook')),
        h('button', { class: 'btn small', onclick: () => { s.close(); tagsSheet([book.id]); } }, icon('tag'), t('manageTags')),
        h('button', { class: 'btn small', onclick: () => { s.close(); moveSheet([book.id]); } }, icon('folder'), t('moveToFolder')),
        h('button', { class: 'btn small', onclick: () => { void shareBooks([book.id]); } }, icon('external'), t('shareFile')),
        ...(!['image', 'cbz', 'anki', 'audio', 'unknown'].includes(book.format) ? [h('button', { class: 'btn small', onclick: () => { s.close(); void import('../ui/convert').then((m) => m.convertSheet(book, () => void refresh())); } }, icon('convert'), t('convertFile'))] : []),
        ...(book.format === 'pdf' ? [h('button', { class: 'btn small', onclick: () => { s.close(); void import('../ui/pdftools').then(async (m) => m.pdfToolsSheet(await db.allBooks(), book, () => void refresh())); } }, icon('file'), t('pdfTools'))] : []),
        h('button', { class: 'btn danger small', onclick: async () => { if (await askDelete([book])) await refresh(); } }, icon('trash'), t('delete')),
      );
      s.body.append(acts);
      s.actions.append(
        h('button', { class: 'btn primary', onclick: () => { s.close(); navigate(`/read/${book.id}`); } }, icon('play'), book.progress ? t('continueReading') : t('open')),
      );
      // (A book with translations kept: «Save the translation as EPUB», before «Delete».)
      void import('../ui/trepubsheet').then(async (m) => { if (!(await m.canSaveTranslation(book.id)) || !s.el.isConnected) return; const del = acts.querySelector('.btn.danger'); const b = h('button', { class: 'btn small', onclick: () => { s.close(); m.translatedEpubSheet(book); } }, icon('books'), t('teAction')); if (del) acts.insertBefore(b, del); else acts.append(b); });
    });
  }

  /** The library's sheet, as Mihon has it: Filter, Sort and Display in one place. */
  function librarySheet(tab: 'filter' | 'sort' | 'display' = 'filter'): void {
    const sh = openSheet(t('libraryOptions'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    const panel = h('div', { class: 'lib-sheet-panel' });
    const tabs = h('div', { class: 'segmented lib-sheet-tabs' });
    const draw = (which: typeof tab) => {
      tabs.replaceChildren(...(['filter', 'sort', 'display'] as const).map((id) => h('button', { type: 'button', 'aria-pressed': String(id === which), onclick: () => draw(id) }, t(id === 'filter' ? 'filters' : id === 'sort' ? 'sortBy' : 'displayMode'))));
      panel.replaceChildren();
      const row = (label: string, on: boolean, click: () => void, ic?: IconName) => h('button', { type: 'button', class: 'lib-opt' + (on ? ' on' : ''), 'aria-pressed': String(on), onclick: () => { click(); draw(which); renderGrid(); } }, ic ? icon(ic) : h('span', { class: 'lib-box one' }), h('span', { class: 'grow', dir: 'auto' }, label));
      // (Several can be on at once: a switch for each. The sheet is not drawn anew, so the switch is seen to move.)
      const toggle = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'switch-row' }, h('span', { dir: 'auto' }, label), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => { set((e.target as HTMLInputElement).checked); renderGrid(); } }));
      if (which === 'filter') {
        const clearBtn = h('button', { type: 'button', class: 'btn tonal small', onclick: () => { updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); setTagFilter(null); draw(which); renderGrid(); } }, icon('close'), t('clearFilters'));
        const any = () => { const c = getSettings(); clearBtn.hidden = !(c.statusFilter.length || c.formatFilter.length || langFilter().size || tagFilter); };
        const several = (title: string, all: [string, string][], now: () => Iterable<string>, save: (v: string[]) => void) => { const on = new Set(now()); panel.append(h('h4', null, title), ...all.map(([id, label]) => toggle(label, on.has(id), (v) => { const n = new Set(now()); if (v) n.add(id); else n.delete(id); save([...n]); any(); }))); };
        several(t('readingStatus'), [['unread', t('statusUnread')], ['reading', t('statusReading')], ['finished', t('statusFinished')]], () => getSettings().statusFilter, (statusFilter) => updateSettings({ statusFilter }));
        const present = new Set(books.map((b) => groupOf(b.format)));
        const groups = FORMAT_GROUPS.filter((g) => present.has(g.id)); const lgs = languagesNow();
        if (lgs.length) several(t('language'), lgs.map((k) => [k, langName(k)]), langFilter, (languageFilter) => updateSettings({ languageFilter }));
        if (groups.length > 1) several(t('format'), groups.map((g) => [g.id, g.label]), () => getSettings().formatFilter, (formatFilter) => updateSettings({ formatFilter }));
        const tags = allTags();
        if (tags.length) { panel.append(h('h4', null, t('tags'))); for (const tg of tags) panel.append(row(tagLabel(tg.name), tagFilter === tg.name, () => setTagFilter(tagFilter === tg.name ? null : tg.name))); }
        any(); panel.append(clearBtn);
      } else if (which === 'sort') {
        for (const [id, label, ic] of SORTS) panel.append(row(label, sort === id, () => { if (sort === id) sortDesc = !sortDesc; else { sort = id; sortDesc = false; } localStorage.setItem('kr.sort', sort); localStorage.setItem('kr.sortDesc', sortDesc ? '1' : '0'); sortLabel.textContent = label; }, sort === id ? (sortDesc ? 'chevronUp' : 'chevronDown') : ic));
        panel.append(h('p', { class: 'hint' }, t('sortDirHint')));
      } else {
        const cur = getSettings();
        panel.append(h('h4', null, t('displayMode')));
        for (const [id, label] of [['compact', t('lookCompact')], ['comfortable', t('lookComfortable')], ['cover', t('lookCover')], ['list', t('lookList')]] as [typeof cur.cardLook, string][]) panel.append(row(label, cur.cardLook === id, () => updateSettings({ cardLook: id })));
        panel.append(h('h4', null, t('itemsPerRow')));
        const val = h('b', null, cur.gridColumns ? localDigits(cur.gridColumns) : t('autoFit'));
        const slider = h('input', { type: 'range', min: '0', max: '7', step: '1', value: String(cur.gridColumns), oninput: () => { const n = +slider.value; updateSettings({ gridColumns: n }); val.textContent = n ? localDigits(n) : t('autoFit'); } }) as HTMLInputElement;
        panel.append(h('div', { class: 'lib-slider' }, slider, val));
        panel.append(h('h4', null, t('badges')));
        panel.append(toggle(t('showProgressOnCovers'), cur.showProgress, (v) => updateSettings({ showProgress: v })),
          toggle(t('showDoneOnCovers'), cur.showDone, (v) => updateSettings({ showDone: v })),
          toggle(t('groupSeries'), cur.groupSeries, (v) => updateSettings({ groupSeries: v })));
        const find = h('button', { type: 'button', class: 'btn small tonal find-volumes', onclick: async () => {
          find.disabled = true; const label = find.lastElementChild!;
          const { findSeriesInFiles } = await import('../seriesfind');
          const n = await findSeriesInFiles((done, total) => { label.textContent = `${t('findVolumes')} · ${localDigits(`${done + 1}/${total}`)}`; }, () => find.isConnected);
          find.disabled = false; label.textContent = t('findVolumes');
          reread(); toast(n ? t('findVolumesDone', { n: countBooks(n) }) : t('findVolumesNone'));
        } }, icon('search'), h('span', null, t('findVolumes'))) as HTMLButtonElement;
        panel.append(find, h('p', { class: 'hint' }, t('findVolumesHint')));
      }
    };
    sh.body.append(tabs, panel);
    draw(tab);
  }

  function renderFormatChips() {
    clear(fmtChips); clear(langChips); langChips.hidden = true;
    const present = new Set(books.map((b) => groupOf(b.format)));
    const groups = FORMAT_GROUPS.filter((g) => present.has(g.id));
    fmtChips.hidden = books.length < 2;
    if (fmtChips.hidden) return;
    const active = new Set(getSettings().formatFilter);
    const toggle = (id: string) => { const next = new Set(active); if (next.has(id)) next.delete(id); else next.add(id); updateSettings({ formatFilter: [...next] }); renderGrid(); };
    for (const g of groups) fmtChips.append(h('button', { type: 'button', class: 'chip small' + (active.has(g.id) ? ' on' : ''), 'aria-pressed': String(active.has(g.id)), onclick: () => toggle(g.id) }, active.has(g.id) ? icon('check') : null, h('span', { lang: g.id === 'image' ? undefined : 'en', dir: 'auto' }, g.label)));
    // Reading status
    const st = new Set(getSettings().statusFilter);
    const states: [string, string, IconName][] = [['unread', t('statusUnread'), 'library'], ['reading', t('statusReading'), 'play'], ['finished', t('statusFinished'), 'check']];
    fmtChips.append(h('span', { class: 'chip-sep' }));
    for (const [id, label, ic] of states) fmtChips.append(h('button', { type: 'button', class: 'chip small' + (st.has(id) ? ' on' : ''), 'aria-pressed': String(st.has(id)), onclick: () => { const next = new Set(st); if (next.has(id)) next.delete(id); else next.add(id); updateSettings({ statusFilter: [...next] }); renderGrid(); } }, icon(st.has(id) ? 'check' : ic), h('span', null, label)));
    // Language: one chip for each language present (names in the interface's language, «Unknown» for books without one),
    // several can be chosen; nothing here while the whole library is in one language.
    const lgs = languagesNow(); const lf = langFilter();
    clear(langChips); langChips.hidden = !lgs.length;
    if (lgs.length) {
      for (const k of lgs) langChips.append(h('button', { type: 'button', class: 'chip small lang-chip' + (lf.has(k) ? ' on' : ''), 'aria-pressed': String(lf.has(k)), dataset: { lang: k }, onclick: () => { const next = new Set(lf); if (next.has(k)) next.delete(k); else next.add(k); updateSettings({ languageFilter: [...next] }); renderGrid(); } }, lf.has(k) ? icon('check') : null, h('span', { dir: 'auto' }, langName(k))));
    }
    if (active.size || st.size || lf.size) fmtChips.append(h('button', { type: 'button', class: 'chip small add', onclick: () => { updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); renderGrid(); } }, icon('close'), h('span', null, t('clearFilters'))));
    // Smart shelves: a filter set kept under a name («unread Arabic PDFs»), one tap to bring back. The chip
    // of the shelf in force is lit; holding or right-clicking a shelf chip removes it.
    const shelves = getSettings().shelves;
    const same = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));
    const current = { formats: [...active], statuses: [...st], tag: tagFilter, languages: [...lf] };
    const onShelf = (sh: (typeof shelves)[number]) => same(sh.formats, current.formats) && same(sh.statuses, current.statuses) && same(sh.languages ?? [], current.languages) && sh.tag === current.tag;
    if (shelves.length) fmtChips.prepend(h('span', { class: 'chip-sep' }));
    for (const sh of [...shelves].reverse()) {
      const chip = h('button', { type: 'button', class: 'chip small shelf' + (onShelf(sh) ? ' on' : ''), 'aria-pressed': String(onShelf(sh)), title: sh.name, onclick: () => { if (onShelf(sh)) { updateSettings({ formatFilter: [], statusFilter: [], languageFilter: [] }); setTagFilter(null); } else { updateSettings({ formatFilter: sh.formats, statusFilter: sh.statuses, languageFilter: sh.languages ?? [] }); setTagFilter(sh.tag); } } }, icon(onShelf(sh) ? 'check' : 'bookmark'), h('span', { dir: 'auto' }, sh.name));
      onHoldOrContext(chip, () => void (async () => { if (!await confirmSheet({ title: sh.name, lines: [t('shelfRemoveConfirm', { name: sh.name })], ok: t('delete') })) return; updateSettings({ shelves: getSettings().shelves.filter((x) => x.id !== sh.id) }); void import('../pinedit').then((m) => m.forgetPlace(P.placeShelf(sh.id))); renderGrid(); })());
      fmtChips.prepend(chip);
    }
    if ((active.size || st.size || lf.size || tagFilter) && !shelves.some(onShelf)) fmtChips.append(h('button', { type: 'button', class: 'chip small add', onclick: async () => {
      const name = ((await askText({ title: t('saveShelf'), label: t('shelfName'), ok: t('save'), cancel: t('cancel') })) ?? '').trim(); if (!name) return;
      updateSettings({ shelves: [...getSettings().shelves, { id: String(Date.now()), name, ...current }] }); toast(t('shelfSaved', { name })); renderGrid();
    } }, icon('plus'), h('span', null, t('saveShelf'))));
  }

  function allTags(): { name: string; count: number }[] {
    const counts = new Map<string, number>();
    for (const tg of tagDefs) counts.set(tg.name, 0);
    for (const b of books) for (const name of b.tags ?? []) counts.set(name, (counts.get(name) ?? 0) + 1);
    return [...counts].map(([name, count]) => ({ name, count })).sort((a, b) => (a.name === FAV_TAG ? -1 : b.name === FAV_TAG ? 1 : a.name === TOREAD_TAG ? -1 : b.name === TOREAD_TAG ? 1 : natural.compare(a.name, b.name)));
  }

  function setTagFilter(name: string | null) {
    moveLevel(() => {
      tagFilter = name;
      if (name) localStorage.setItem('kr.tag', name); else localStorage.removeItem('kr.tag');
      renderGrid();
    });
  }

  function renderTagChips() {
    clear(tagChips);
    // (Pinned tags first, in their pin order — the Favourites and To-read chips stay at the head.)
    const all = allTags(); const lead = all.filter((x) => x.name === FAV_TAG || x.name === TOREAD_TAG);
    const tags = [...lead, ...P.pinsFirst(all.filter((x) => !lead.includes(x)), P.pinnedIn(P.placeMain), (x) => P.pinTag(x.name))];
    tagChips.hidden = !tags.length;
    if (!tags.length) return;
    for (const tag of tags) {
      const on = tagFilter === tag.name; const pinned = pinnedHere(P.pinTag(tag.name), P.placeMain);
      const fav = tag.name === FAV_TAG; const toRead = tag.name === TOREAD_TAG;
      const c = h('button', { type: 'button', class: 'chip small' + (on ? ' on' : '') + (fav ? ' fav' : ''), 'aria-pressed': String(on), title: t('booksInFolder', { n: tag.count }), ...(pinned ? { dataset: { pinned: '1' } } : {}), onclick: () => setTagFilter(on ? null : tag.name) }, on ? icon('check') : icon(fav ? 'heartFill' : toRead ? 'clock' : pinned ? 'pin' : 'tag'), h('span', { dir: 'auto' }, tagLabel(tag.name)));
      if (fav || toRead) { tagChips.append(c); continue; }
      onHoldOrContext(c, () => tagSheet(tag.name));
      tagChips.append(c);
    }
    if (tagFilter) tagChips.append(h('button', { type: 'button', class: 'chip small add', 'aria-label': t('addBooks'), title: t('addBooks'), onclick: () => void addBooksToTag(tagFilter!) }, icon('plus'), h('span', null, t('addBooks'))));
  }

  async function saveTagDefs(next: TagDef[]): Promise<void> { tagDefs = next; await db.setMeta('tags', next); }
  /** Remember a tag so it stays (also when empty) until it is deleted. */
  async function declareTag(name: string): Promise<void> {
    if (name === FAV_TAG || name === TOREAD_TAG || tagDefs.some((x) => x.name === name)) return;
    await saveTagDefs([...tagDefs, { name, createdAt: Date.now() }]);
  }

  /** A searchable checklist of the library's books. */
  function bookChecklist(initial: Iterable<string>, onChange?: (n: number) => void): { el: HTMLElement; selected: Set<string>; focus: () => void } {
    const sel = new Set(initial);
    const search = h('input', { type: 'search', placeholder: t('searchLibrary'), dir: 'auto', class: 'book-pick-search' }) as HTMLInputElement;
    const count = h('span', { class: 'hint' });
    const list = h('div', { class: 'book-pick' });
    const all = [...books].sort((a, b) => natural.compare(a.title, b.title));
    let visible: Book[] = all;
    const sync = () => { count.textContent = t('selectedCount', { n: localDigits(sel.size) }); onChange?.(sel.size); };
    const draw = () => {
      const q = search.value.trim().toLocaleLowerCase();
      const qw = q ? searchFormOf(q).split(/\s+/).filter(Boolean) : []; visible = qw.length ? all.filter((b) => { const k = searchFormOf(`${namesSearchForm(b)} ${b.fileName}`); return qw.every((w) => k.includes(w)); }) : all;
      clear(list);
      if (!visible.length) { list.append(h('p', { class: 'hint', style: { margin: '8px 2px' } }, t('noResults'))); return; }
      for (const b of visible.slice(0, 400)) {
        const url = coverUrl(b);
        const thumb = h('span', { class: 'thumb' });
        if (url) thumb.append(h('img', { src: url, alt: '', loading: 'lazy', decoding: 'async' })); else { const [c1, c2] = coverColors(b.title); thumb.style.background = `linear-gradient(160deg, ${c1}, ${c2})`; }
        const row = h('label', { class: 'book-pick-row' + (sel.has(b.id) ? ' on' : '') },
          h('input', { type: 'checkbox', checked: sel.has(b.id), onchange: (e: Event) => { const on = (e.target as HTMLInputElement).checked; if (on) sel.add(b.id); else sel.delete(b.id); row.classList.toggle('on', on); sync(); } }),
          thumb,
          h('span', { class: 'meta' }, h('b', { dir: 'auto' }, b.title), b.author ? h('small', { dir: 'auto' }, b.author) : null));
        list.append(row);
      }
    };
    const toggleAll = h('button', { type: 'button', class: 'btn small', onclick: () => { const every = visible.every((b) => sel.has(b.id)); for (const b of visible) { if (every) sel.delete(b.id); else sel.add(b.id); } draw(); sync(); } }, icon('check'), t('selectAll'));
    search.addEventListener('input', draw);
    draw(); sync();
    return { el: h('div', { class: 'book-pick-wrap' }, h('div', { class: 'book-pick-bar' }, search, toggleAll), count, list), selected: sel, focus: () => search.focus() };
  }

  /** Create a tag, optionally putting some books in it right away. */
  function newTagSheet(): void {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(t('newTag'), t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      const name = h('input', { type: 'text', placeholder: t('tagName'), dir: 'auto', style: { width: '100%' } }) as HTMLInputElement;
      const pickCb = h('input', { type: 'checkbox' }) as HTMLInputElement;
      let picker: ReturnType<typeof bookChecklist> | null = null;
      const holder = h('div', { hidden: true, style: { marginTop: '8px' } });
      const createBtn = h('button', { class: 'btn primary small', type: 'button' }, icon('check'), t('create')) as HTMLButtonElement;
      pickCb.addEventListener('change', () => {
        holder.hidden = !pickCb.checked;
        if (pickCb.checked && !picker) { picker = bookChecklist([]); holder.append(picker.el); }
      });
      const done = async () => {
        const n = name.value.trim();
        if (!n) { name.focus(); return; }
        if (n === FAV_TAG || n === TOREAD_TAG || allTags().some((x) => x.name === n)) { toast(t('tagExists'), 'error'); name.focus(); return; }
        createBtn.disabled = true;
        await declareTag(n);
        const ids = pickCb.checked && picker ? [...picker.selected] : [];
        if (ids.length) await setTag(ids, n, true);
        s.close();
        setTagFilter(n);
        toast(ids.length ? t('addedToTag', { n: localDigits(ids.length), name: n }) : t('tagCreated'));
      };
      s.body.append(
        h('form', { onsubmit: (e: Event) => { e.preventDefault(); void done(); } }, name),
        h('label', { class: 'switch-row', hidden: !books.length }, h('span', null, t('addBooksNow')), pickCb),
        holder);
      createBtn.addEventListener('click', () => void done());
      s.actions.append(createBtn);
      setTimeout(() => name.focus(), 80);
    });
  }

  /** Pick books from the library to put in (or take out of) a tag. */
  function addBooksToTag(tag: string): void {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(tagLabel(tag), t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      const before = new Set(books.filter((b) => (b.tags ?? []).includes(tag)).map((b) => b.id));
      const picker = bookChecklist(before);
      s.body.append(picker.el);
      s.actions.append(h('button', { class: 'btn primary small', type: 'button', onclick: async () => {
        const add = [...picker.selected].filter((id) => !before.has(id));
        const drop = [...before].filter((id) => !picker.selected.has(id));
        s.close();
        if (add.length) await setTag(add, tag, true);
        if (drop.length) await setTag(drop, tag, false);
        if (add.length) toast(t('addedToTag', { n: localDigits(add.length), name: tagLabel(tag) }));
      } }, icon('check'), t('done')));
    });
  }

  async function setTag(ids: string[], name: string, on: boolean): Promise<void> {
    const at = Date.now();
    if (on) await declareTag(name);
    for (const id of ids) {
      const bk = books.find((b) => b.id === id);
      const next = new Set(bk?.tags ?? []);
      if (on) next.add(name); else next.delete(name);
      const tags = [...next];
      await db.updateBook(id, (b) => { if (tags.length) b.tags = tags; else delete b.tags; b.tagsAt = at; });
      if (bk) { if (tags.length) bk.tags = tags; else delete bk.tags; bk.tagsAt = at; }
    }
    renderGrid();
  }

  function tagsSheet(ids: string[]) {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(t('tags'), t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      s.body.style.fontSize = '14px';
      const list = h('div', { class: 'dest-list' });
      const input = h('input', { type: 'text', placeholder: t('newTag'), dir: 'auto', style: { flex: '1' } }) as HTMLInputElement;
      const draw = () => {
        clear(list);
        const sel = books.filter((b) => ids.includes(b.id));
        const tags = allTags();
        if (!tags.length) { list.append(h('p', { style: { color: 'var(--md-on-surface-dim)', margin: '8px 2px' } }, t('noTags'))); return; }
        for (const tag of tags) {
          const on = sel.length > 0 && sel.every((b) => (b.tags ?? []).includes(tag.name));
          list.append(h('label', { class: 'dest-row check-row' + (on ? ' on' : '') },
            h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => { void setTag(ids, tag.name, (e.target as HTMLInputElement).checked).then(draw); } }),
            icon(tagIcon(tag.name)),
            h('span', { class: 'name' }, h('bdi', null, tagLabel(tag.name)), h('span', { style: { color: 'var(--md-on-surface-dim)', fontSize: '12px' } }, ` · ${localDigits(tag.count)}`))));
        }
      };
      const add = () => { const name = input.value.trim(); if (!name) return; input.value = ''; void setTag(ids, name, true).then(draw); };
      s.body.append(
        h('form', { onsubmit: (e: Event) => { e.preventDefault(); add(); }, class: 'field-line' }, input, h('button', { class: 'btn primary small', type: 'submit' }, icon('plus'), t('addTag'))),
        list);
      draw();
      s.actions.append(h('button', { class: 'btn primary small', type: 'button', onclick: () => s.close() }, icon('check'), t('done')));
    });
  }

  function tagSheet(name: string) {
    void Promise.all([import('../ui/dom'), pinMenu()]).then(([{ openSheet }, { pinRows }]) => {
      const s = openSheet(name, t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      s.body.append(h('ul', { class: 'plain-list' },
        ...pinRows(P.pinTag(name), P.placeMain, () => s.close(), drawn, '').slice(0, 1).map((b) => h('li', null, b)), // (Pin / Unpin only: the chips' order is the pins' own)
        h('li', null, h('button', { type: 'button', onclick: async () => { s.close(); const next = await askName(t('renameTag'), name, t('tagName')); if (next && next !== name) await renameTag(name, next); } }, icon('type'), t('renameTag'))),
        h('li', null, h('button', { type: 'button', onclick: async () => { if (!await confirmSheet({ title: t('deleteTag'), lines: [t('deleteTagConfirm', { name })], ok: t('deleteTag') })) return; s.close(); await deleteTag(name); } }, icon('trash'), t('deleteTag')))));
    });
  }

  async function renameTag(from: string, to: string): Promise<void> {
    const at = Date.now();
    for (const b of books) {
      if (!(b.tags ?? []).includes(from)) continue;
      const tags = [...new Set((b.tags ?? []).map((x) => (x === from ? to : x)))];
      await db.updateBook(b.id, (x) => { x.tags = tags; x.tagsAt = at; });
      b.tags = tags; b.tagsAt = at;
    }
    await saveTagDefs([...tagDefs.filter((x) => x.name !== from && x.name !== to), { name: to, createdAt: Date.now() }]);
    await (await import('../pinedit')).renamePlace(P.placeTag(from), P.placeTag(to));
    void import('../sync').then((m) => m.markDeleted(`tag:${from}`)).catch(() => {});
    if (tagFilter === from) setTagFilter(to); else renderGrid();
  }

  async function deleteTag(name: string): Promise<void> {
    const at = Date.now();
    for (const b of books) {
      if (!(b.tags ?? []).includes(name)) continue;
      const tags = (b.tags ?? []).filter((x) => x !== name);
      await db.updateBook(b.id, (x) => { if (tags.length) x.tags = tags; else delete x.tags; x.tagsAt = at; });
      if (tags.length) b.tags = tags; else delete b.tags;
      b.tagsAt = at;
    }
    await saveTagDefs(tagDefs.filter((x) => x.name !== name));
    const pe = await import('../pinedit'); await pe.forgetPlace(P.placeTag(name)); await pe.forgetPinItems([P.pinTag(name)]);
    void import('../sync').then((m) => m.markDeleted(`tag:${name}`)).catch(() => {});
    if (tagFilter === name) setTagFilter(null); else renderGrid();
  }

  /** Read: marked so, or read to its end and not marked otherwise. */
  function isDone(b: Book): boolean { return b.done ?? (b.progress?.pct ?? 0) >= 0.98; }
  async function setDone(ids: string[], on: boolean): Promise<void> {
    const at = Date.now();
    for (const id of ids) {
      await db.updateBook(id, (b) => { b.done = on; b.doneAt = at; });
      const bk = books.find((b) => b.id === id); if (bk) { bk.done = on; bk.doneAt = at; }
    }
    renderGrid();
  }
  /** The languages present in the library (more than one: the filter is shown), and the ones chosen among them. */
  const languagesNow = (): string[] => { const l = languagesOf(books); return l.length > 1 ? l : []; };
  // (None chosen: no look through the books — every card drawn asks where its pin would be.)
  function langFilter(): Set<string> { if (!getSettings().languageFilter.length) return new Set(); const here = new Set(languagesNow()); return new Set(getSettings().languageFilter.filter((x) => here.has(x))); }
  const langName = (k: string): string => langLabel(k, getLang(), t('languageUnknown'));
  function statusOf(b: Book): string {
    const pct = b.progress?.pct ?? 0;
    if (isDone(b)) return 'finished';
    return b.lastOpenedAt || pct > 0 ? 'reading' : 'unread';
  }

  function renderChips() {
    clear(chips);
    chips.hidden = false;
    const importChip = getSettings().importButton === 'chips' ? h('button', { type: 'button', class: 'chip add import-chip', 'aria-label': t('importBooks'), title: t('importBooks'), onclick: () => importMenu() }, icon('import'), h('span', null, t('importBooks'))) : null;
    if (!books.length) { if (importChip) chips.append(importChip); else chips.hidden = true; return; }
    const chip = (label: string, id: string | null, iconName?: IconName) => {
      const c = h('button', { type: 'button', class: 'chip' + (activeFolder === id ? ' on' : ''), role: 'tab', 'aria-selected': String(activeFolder === id), dataset: { folder: id ?? '' }, onclick: () => openFolder(id) }, iconName ? icon(iconName) : null, h('span', { dir: 'auto' }, label));
      // Drop target for dragged books
      c.addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('text/kr-book')) { e.preventDefault(); c.classList.add('drop'); } });
      c.addEventListener('dragleave', () => c.classList.remove('drop'));
      c.addEventListener('drop', async (e) => { e.preventDefault(); c.classList.remove('drop'); const ids = (e.dataTransfer?.getData('text/kr-book') ?? '').split(',').filter(Boolean); await moveBooks(ids, id); });
      if (id) { let pt: number | undefined; c.addEventListener('contextmenu', (e) => { e.preventDefault(); folderSheet(id); }); c.addEventListener('pointerdown', () => { pt = window.setTimeout(() => folderSheet(id), 560); }); const cancel = () => window.clearTimeout(pt); c.addEventListener('pointerup', cancel); c.addEventListener('pointerleave', cancel); }
      return c;
    };
    chips.append(chip(t('allBooks'), null, 'library'));
    for (const f of folders) chips.append(chip(f.name, f.id, 'folder'));
    chips.append(h('button', { type: 'button', class: 'chip add', onclick: () => void newFolder() }, icon('folderPlus'), h('span', null, t('newFolder'))));
    if (importChip) chips.append(importChip);
    chips.append(h('button', { type: 'button', class: 'chip add', onclick: () => newTagSheet() }, icon('tag'), h('span', null, t('newTag'))));
  }

  function askName(title: string, initial = '', placeholder = t('folderName')): Promise<string | null> {
    return import('../ui/dom').then(({ openSheet }) => new Promise<string | null>((resolve) => {
      const sh = openSheet(title, t('close'));
      sh.body.style.fontFamily = 'var(--font-ui)';
      const input = h('input', { type: 'text', value: initial, placeholder, style: { width: '100%' }, dir: 'auto', autofocus: true }) as HTMLInputElement;
      const done = () => { const v = input.value.trim(); sh.close(); resolve(v || null); };
      sh.body.append(h('form', { onsubmit: (e: Event) => { e.preventDefault(); done(); } }, input));
      sh.actions.append(h('button', { class: 'btn primary small', type: 'button', onclick: done }, icon('check'), initial ? t('rename') : t('create')));
      sh.el.addEventListener('transitionend', () => undefined);
      const obs = new MutationObserver(() => { if (!document.body.contains(sh.el)) { obs.disconnect(); resolve(null); } });
      obs.observe(document.body, { childList: true });
      setTimeout(() => input.focus(), 80);
    }));
  }

  async function newFolder(): Promise<string | null> {
    const name = await askName(t('newFolder'));
    if (!name) return null;
    return createFolder(name);
  }

  async function createFolder(name: string): Promise<string> {
    const f: Folder = { id: uid(), name, createdAt: Date.now() };
    folders = [...folders, f];
    await db.setMeta('folders', folders);
    renderChips(); renderGrid();
    return f.id;
  }

  /** Books put in a folder or taken out of any — dropped on a folder's card or chip, or «Move to folder» — with «Undo»
   *  (src/ui/moveundo.ts). */
  async function moveBooks(ids: string[], folderId: string | null): Promise<void> {
    const was = new Map<string, string | null>(); for (const id of ids) { const f = books.find((b) => b.id === id)?.folderId ?? null; if (f !== folderId) was.set(id, f); }
    await moveToFolder(ids, folderId);
    for (const id of ids) { const bk = books.find((b) => b.id === id); if (bk) { if (folderId) bk.folderId = folderId; else delete bk.folderId; } }
    setSelecting(false);
    renderGrid();
    if (was.size) void import('../ui/moveundo').then((m) => m.offerMoveUndo(was, folderId, folders.find((f) => f.id === folderId)?.name ?? '', reread));
  }

  function moveSheet(ids: string[]) {
    import('../ui/dom').then(({ openSheet }) => {
      const s = openSheet(t('moveToFolder'), t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      const item = (name: string, iconName: IconName, fn: () => void) => h('li', null, h('button', { type: 'button', onclick: async () => { s.close(); await fn(); } }, icon(iconName), name));
      s.body.append(h('ul', { class: 'plain-list' },
        ...folders.map((f) => item(f.name, 'folder', () => moveBooks(ids, f.id))),
        item(t('newFolder'), 'folderPlus', async () => { const id = await newFolder(); if (id) await moveBooks(ids, id); }),
        item(t('noFolder'), 'close', () => moveBooks(ids, null))));
    });
  }

  function folderSheet(id: string) {
    const f = folders.find((x) => x.id === id);
    if (!f) return;
    void Promise.all([import('../ui/dom'), pinMenu()]).then(([{ openSheet }, { pinRows }]) => {
      const s = openSheet(f.name, t('close'));
      s.body.style.fontFamily = 'var(--font-ui)';
      s.body.append(h('ul', { class: 'plain-list' },
        ...(getSettings().libraryView === 'cards' ? pinRows(P.pinFolder(id), P.placeMain, () => s.close(), drawn, '').map((b) => h('li', null, b)) : []),
        h('li', null, h('button', { type: 'button', onclick: async () => { s.close(); const name = await askName(t('renameFolder'), f.name); if (name) { folders = await renameFolder(id, name); renderChips(); renderGrid(); } } }, icon('type'), t('renameFolder'))),
        h('li', null, h('button', { type: 'button', onclick: async () => { if (!await confirmSheet({ title: t('deleteFolder'), lines: [t('deleteFolderConfirm', { name: f.name })], ok: t('deleteFolder') })) return; folders = await deleteFolder(id); for (const b of books) if (b.folderId === id) delete b.folderId; if (activeFolder === id) { activeFolder = null; localStorage.removeItem('kr.folder'); } renderChips(); renderGrid(); s.close(); } }, icon('trash'), t('deleteFolder')))));
    });
  }

  let prewarmed = '';
  function renderResume() {
    clear(resume);
    const last = [...books].filter((b) => b.lastOpenedAt && !isDone(b)).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0];
    // (Inside a folder, a tag or a series the card is that place's own last-read book, drawn with the grid — not the library's.)
    resume.hidden = !last || selecting || !!query || !!activeFolder || !!tagFilter || !!activeSeries;
    if (resume.hidden || !last) return;
    if (prewarmed !== last.id) { prewarmed = last.id; void import('../formats').then((m) => m.prewarm(last, () => db.getFile(last.id))); }
    const pct = Math.round((last.progress?.pct ?? 0) * 100);
    const cover = h('div', { class: 'cover' });
    const url = coverUrl(last);
    if (url) cover.appendChild(h('img', { src: url, alt: '' })); else { const [c1, c2] = coverColors(last.title); cover.style.background = `linear-gradient(160deg, ${c1}, ${c2})`; }
    resume.append(
      cover,
      h('div', { class: 'resume-meta' },
        h('div', { class: 'eyebrow' }, t('continueReading')),
        h('div', { class: 'bt', dir: 'auto' }, last.title),
        h('div', { class: 'sub' }, last.author ? h('span', { class: 'by', dir: 'auto' }, last.author) : null, h('span', null, last.author ? '· ' : null, h('bdi', null, formatPercent(pct)))),
        h('div', { class: 'bar' }, h('span', { style: { width: `${pct}%` } }))),
      h('button', { class: 'btn primary small', type: 'button', onclick: () => navigate(`/read/${last.id}`) }, icon('play'), t('open')));
  }

  function renderGoal() {
    const goal = getSettings().readingGoalMinutes;
    const today = books.reduce((a, b) => a + ((liveStatsOf(b.id) ?? b.stats)?.days?.[todayKey()]?.ms ?? 0), 0);
    clear(heroGoal);
    heroGoal.hidden = !goal;
    if (!goal) return;
    heroGoal.append(
      h('span', null, `${t('today')}: ${t('goalProgress', { done: Math.round(today / 60000), goal })}`),
      h('div', { class: 'bar' }, h('span', { style: { width: `${Math.min(100, (today / (goal * 60000)) * 100)}%` } })));
  }

  /** A line from the reader's own highlights, a different one each day; a tap opens the book at it. */
  function renderQuote() {
    clear(heroQuote);
    const all = books.flatMap((b) => [...b.highlights.map((hl) => ({ b, id: hl.id, text: hl.text, kind: 'hl' as const })), ...(b.pdfHighlights ?? []).map((hl) => ({ b, id: hl.id, text: hl.text, kind: 'hl' as const }))]).filter((q) => q.text.trim().length >= 20);
    heroQuote.hidden = !getSettings().showQuote || !all.length;
    if (heroQuote.hidden) return;
    // (The day picks the line, so it stays the same all day and changes tomorrow.)
    const day = Math.floor(Date.now() / 86400000); let x = day * 2654435761 % 2147483647; x = (x * 48271) % 2147483647;
    const q = all[x % all.length];
    heroQuote.append(
      h('button', { type: 'button', class: 'quote-body', onclick: () => { sessionStorage.setItem('kr.jump', JSON.stringify({ bookId: q.b.id, kind: q.kind, id: q.id })); navigate(`/read/${q.b.id}`); } },
        h('div', { class: 'quote-text', dir: 'auto' }, `«${q.text.replace(/\s+/g, ' ').trim().slice(0, 220)}${q.text.length > 220 ? '…' : ''}»`),
        h('div', { class: 'quote-from', dir: 'auto' }, q.b.title)),
      iconButton('close', t('hideQuotes'), () => { updateSettings({ showQuote: false }); renderQuote(); }));
  }

  /** «Continue reading»: the book last read in this tag, folder or series, with where it stopped. */
  function continueCard(book: Book): HTMLElement {
    const url = coverUrl(book); const [c1, c2] = coverColors(book.title);
    const pct = Math.round((book.progress?.pct ?? 0) * 100);
    const open = () => navigate(`/read/${book.id}`);
    const el = h('div', { class: 'continue-card', role: 'button', tabindex: '0', onclick: open, onkeydown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } } },
      url ? h('img', { src: url, alt: '' }) : h('div', { class: 'cover gen', style: { background: `linear-gradient(135deg, ${c1}, ${c2})` } }),
      h('div', { class: 'continue-text' },
        h('div', { class: 'continue-kicker' }, icon('play'), t('continueReading')),
        h('div', { class: 'continue-title', dir: 'auto' }, book.title),
        h('div', { class: 'continue-meta' }, `${formatPercent(pct)} · ${formatDate(book.lastOpenedAt ?? book.addedAt)}`),
        h('div', { class: 'bar' }, h('i', { style: { width: `${pct}%` } }))),
      h('button', { type: 'button', class: 'btn small primary', onclick: (e: Event) => { e.stopPropagation(); open(); } }, icon('play'), t('resume')));
    return el;
  }

  function renderGrid() {
    // (What is chosen is what is listed: a book the folder, tag, search or filter now hides is let go, so no action
    // reaches a book the reader cannot see.)
    if (selecting && selected.size) { const shown = new Set(sorted().map((b) => b.id)); for (const id of [...selected]) if (!shown.has(id)) selected.delete(id); }
    clear(grid);
    // (The level shown, for Back's check that a press changed something: src/native.ts.)
    if (levelHost) levelHost.dataset.level = `${levelKey()}|${selecting ? 's' : ''}|${query ? 'q' : ''}`;
    renderResume();
    renderGoal();
    renderQuote();
    renderSelBar();
    renderChips();
    renderTagChips();
    renderFormatChips();
    const list = sorted();
    heroSub.textContent = countBooks(books.length);
    applyImportPlace();
    if (!books.length) {
      grid.append(h('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, h('div', { class: 'glyph' }, icon('empty')), h('h2', null, t('emptyLibraryTitle')), h('p', null, t('emptyLibraryBody')),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary large', onclick: () => importMenu() }, icon('import'), t('importBooks')),
          h('button', { class: 'btn tonal large', onclick: () => void addSamples() }, icon('books'), t('sampleBooks'))),
        h('p', { style: { fontSize: '13px' } }, t('sampleBooksBody'))));
      return;
    }
    if (!list.length && tagFilter && !query) {
      const tag = tagFilter;
      grid.append(h('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, h('div', { class: 'glyph' }, icon(tag === FAV_TAG ? 'heart' : 'tag')), h('p', null, t('emptyTagBody')),
        h('div', { class: 'actions' },
          h('button', { class: 'btn primary', onclick: () => addBooksToTag(tag) }, icon('plus'), t('addBooks')),
          h('button', { class: 'btn', onclick: () => setTagFilter(null) }, icon('close'), t('clearFilters')))));
      return;
    }
    if (!list.length) { grid.append(h('div', { class: 'empty', style: { gridColumn: '1 / -1' } }, h('p', null, tagFilter && !query ? t('noTaggedBooks') : activeFolder && !query ? t('emptyFolder') : t('noResults')),
      tagFilter && !query ? h('button', { class: 'btn small', onclick: () => setTagFilter(null) }, icon('close'), t('clearFilters')) : activeFolder && !query ? h('button', { class: 'btn small', onclick: () => input.click() }, icon('import'), t('importHere')) : null)); return; }
    // (Folder cards and the device's shelf: cells below, after the pinned ones — src/pins.ts.)
    const lead: Cell[] = [];
    if (getSettings().libraryView === 'cards' && !activeFolder && !activeSeries && !query && !tagFilter) { folders.forEach((f) => lead.push({ folder: f })); if (canScanWhole() && getSettings().deviceShelf) lead.push({ device: true }); }
    // Inside a tag or a folder: the book last read there, to pick up where it was left.
    if ((tagFilter || activeFolder || activeSeries) && !query && !selecting) { const last = list.filter((b) => b.progress && (b.progress.pct ?? 0) < 0.98 && !b.done).sort((a, b) => (b.lastOpenedAt ?? 0) - (a.lastOpenedAt ?? 0))[0]; if (last && last.lastOpenedAt) grid.appendChild(continueCard(last)); }
    // A big library's cards come in batches as the grid is scrolled (a thousand cards at once would hold the
    // page for seconds); the first batch fills the screen and more.
    // A series as one card (its volumes inside), where the shelf is the library's own page.
    let cells: Cell[] = list;
    // Pins of this place (src/pins.ts): a pinned book stands on its own, out of its series' card.
    const place = pinPlace(); const pinList = place ? P.pinnedIn(place) : [];
    const pinnedBooks = new Set(pinList.filter((x) => x.startsWith('b:')).map((x) => x.slice(2)));
    if (getSettings().groupSeries && !activeSeries && !query && getSettings().libraryView === 'cards') {
      const groups = new Map<string, Group>();
      const of = seriesNow();
      for (const b of list) { const p = of.get(b.id); if (!p || pinnedBooks.has(b.id)) continue; const g = groups.get(p.key); if (g) g.vols.push(b); else groups.set(p.key, { series: p.name, key: p.key, vols: [b], group: true }); }
      const placed = new Set<string>();
      cells = [];
      for (const b of list) {
        const p = of.get(b.id); const g = p && !pinnedBooks.has(b.id) ? groups.get(p.key) : undefined;
        if (!g || g.vols.length < 2) { cells.push(b); continue; }
        if (!placed.has(g.key)) { placed.add(g.key); cells.push(g); }
      }
    }
    shownGroups = new Map(cells.filter((c): c is Group => 'group' in c).map((g) => [g.key, g.vols.map((b) => b.id)]));
    // The pinned first, in their order, whatever the sort; then the folders, the device's shelf, the rest.
    const pinKey = (c: Cell) => ('group' in c ? P.pinSeries(c.key) : 'folder' in c ? P.pinFolder(c.folder.id) : 'device' in c ? '' : P.pinBook(c.id));
    cells = P.pinsFirst([...lead, ...cells], pinList, pinKey);
    if (activeSeries) {
      const name = list.length ? seriesNow().get(list[0].id)?.name ?? '' : '';
      if (!list.length) { activeSeries = null; localStorage.removeItem('kr.series'); renderGrid(); return; }
      grid.append(h('div', { class: 'series-bar', style: { gridColumn: '1 / -1' } },
        h('button', { type: 'button', class: 'chip on', 'data-icon': 'back', onclick: () => openSeriesHere(null) }, icon('back'), h('span', { dir: 'auto' }, name)),
        h('span', { class: 'src' }, countVolumes(list.length))));
    }
    const BATCH = 60;
    let at = 0;
    const cellEl = (c: Cell) => ('group' in c ? seriesCard(c.series, c.key, c.vols) : 'folder' in c ? folderCard(c.folder) : 'device' in c ? deviceCard() : card(c));
    const more = () => { const end = Math.min(cells.length, at + BATCH); for (; at < end; at++) grid.appendChild(cellEl(cells[at])); if (at < cells.length) grid.appendChild(sentinel); else sentinel.remove(); };
    const sentinel = h('div', { class: 'grid-more', 'aria-hidden': 'true' });
    gridMore?.disconnect();
    gridMore = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) more(); }, { rootMargin: '150% 0px' });
    more();
    if (at < cells.length) gridMore.observe(sentinel);
    paintBusy();
  }
  let gridMore: IntersectionObserver | null = null;
  // What the grid lists: a book, a series as one card, a folder, the device's shelf.
  type Group = { series: string; key: string; vols: Book[]; group: true };
  type Cell = Book | Group | { folder: Folder } | { device: true };

  // What is on its way into the library (busy.ts): a file being downloaded as a dimmed card of its own at the
  // head of the shelf, a book being filled (a novel's chapters) dimmed under its progress — clear once done.
  const veil = (pct: number) => h('div', { class: 'busy-veil' }, h('span', { class: 'busy-pct' }, pct >= 0 ? formatPercent(pct) : ''), h('div', { class: 'busy-bar' + (pct < 0 ? ' busy-any' : '') }, h('i', { style: { width: `${Math.max(0, pct)}%` } })));
  const setVeil = (cover: Element, pct: number) => {
    const v = cover.querySelector(':scope > .busy-veil');
    if (!v) { cover.append(veil(pct)); return; }
    v.querySelector('.busy-pct')!.textContent = pct >= 0 ? formatPercent(pct) : '';
    v.querySelector('.busy-bar')!.classList.toggle('busy-any', pct < 0);
    (v.querySelector('.busy-bar i') as HTMLElement).style.width = `${Math.max(0, pct)}%`;
  };
  function paintBusy(): void {
    const all = busyNow();
    const forBook = new Map(all.filter((b) => b.bookId).map((b) => [b.bookId!, b]));
    grid.querySelectorAll<HTMLElement>('.book-card[data-book]').forEach((el) => {
      const b = forBook.get(el.dataset.book!); const cover = el.querySelector('.cover'); if (!cover) return;
      el.classList.toggle('busy', !!b);
      if (b) setVeil(cover, b.pct); else cover.querySelector(':scope > .busy-veil')?.remove();
    });
    // (Files on their way, not books yet: on the library's own shelf, not inside a folder, a tag or a search.)
    const onShelf = !activeFolder && !activeSeries && !tagFilter && !query && books.length > 0;
    const coming = onShelf ? all.filter((b) => !b.bookId) : [];
    const have = new Map<string, HTMLElement>(); grid.querySelectorAll<HTMLElement>('.busy-card').forEach((el) => have.set(el.dataset.busy!, el));
    for (const [k, el] of have) if (!coming.some((b) => b.key === k)) el.remove();
    let after: Element | null = grid.querySelector('.continue-card');
    for (const b of coming) {
      let el = have.get(b.key);
      if (!el) {
        const [c1, c2] = coverColors(b.title);
        const gen = h('div', { class: 'gen' }, h('div', { class: 't', dir: 'auto' }, b.title));
        gen.style.setProperty('--c1', c1); gen.style.setProperty('--c2', c2);
        el = h('div', { class: 'book-card busy busy-card', role: 'listitem', dataset: { busy: b.key }, title: b.title }, h('div', { class: 'cover' }, gen), h('div', { class: 'book-meta' }, h('div', { class: 'bt', dir: 'auto' }, b.title), h('div', { class: 'ba' }, t('downloadingNow'))));
        if (after) after.after(el); else grid.prepend(el);
      }
      setVeil(el.querySelector('.cover')!, b.pct);
      after = el;
    }
  }
  const offBusy = onBusy(() => { if (!root.isConnected) { offBusy(); return; } paintBusy(); });
  // (A book added or removed elsewhere — a download done, a novel added from its source, another tab — drawn at
  // once, without leaving and coming back.)
  let booksTimer = 0;
  const booksChanged = () => {
    if (!root.isConnected) { window.removeEventListener('kr:books', booksChanged); return; }
    clearTimeout(booksTimer);
    booksTimer = window.setTimeout(async () => {
      const held = heldBooks(); const now = (await db.allBooks()).filter((b) => !held.has(b.id)); const had = new Set(books.map((b) => b.id));
      if (now.length !== had.size || now.some((b) => !had.has(b.id))) void refresh();
    }, 300);
  };
  window.addEventListener('kr:books', booksChanged);

  async function addSamples() {
    toast(t('addingSamples'), 'info', 60000);
    try {
      const { importSamples } = await import('../samples');
      const added = await importSamples();
      toast(t('imported', { n: countBooks(added.length) }));
      await refresh();
    } catch (err) {
      toast(t('importFailed', { name: 'samples', error: String((err as Error)?.message ?? err) }), 'error', 5000);
    }
  }

  async function refresh() {
    // (Books deleted a moment ago are held for «Undo»: left out — src/ui/deletebooks.ts.)
    { const held = heldBooks(); books = (await listBooks()).filter((b) => !held.has(b.id)); }
    folders = (await db.getMeta<Folder[]>('folders')) ?? [];
    tagDefs = (await db.getMeta<TagDef[]>('tags')) ?? [];
    await P.loadPins();
    if (activeFolder && !folders.some((f) => f.id === activeFolder)) activeFolder = null;
    if (tagFilter && !tagDefs.some((x) => x.name === tagFilter) && !books.some((b) => (b.tags ?? []).includes(tagFilter!))) { tagFilter = null; localStorage.removeItem('kr.tag'); }
    renderGrid();
  }

  // (Said once, at the end: a file that could not be added is named beside the ones that were — the «added» that
  // followed at once took its error off the screen.)
  function sayImported(ok: number, failed: string[]): void {
    const added = ok ? t('imported', { n: countBooks(ok) }) : '';
    if (failed.length) toast([added, ...failed.slice(0, 3), failed.length > 3 ? signed(failed.length - 3) : ''].filter(Boolean).join('\n'), 'error', 5000 + 2000 * Math.min(3, failed.length));
    else if (ok) toast(added);
  }
  async function doImport(files: FileList | File[], folderId: string | null = activeFolder, unread: string[] = []) {
    const adding = t('importing', { n: countBooks(files.length) });
    toast(adding, 'info', 60000);
    let ok = 0;
    const target = folderId; const filed: Promise<unknown>[] = []; const failed = [...unread];
    await importFiles(files, (book, file, err) => {
      if (book) { ok++; if (target) filed.push(db.updateBook(book.id, (b) => { b.folderId = target; b.folderAt = stampAfter(b.folderAt); })); }
      else failed.push(t('importFailed', { name: `\u2068${file.name}\u2069`, error: String((err as Error)?.message ?? err) }));
    }, (said) => { if (said && files.length + unread.length > 1) failed.push(said); });
    await Promise.all(filed);
    // (Its own word only: an archive without pictures, or one cancelled, has said so itself — src/comic/prepare.ts. Among
    // several files the closing word takes that off the screen, so it is said again there.)
    hideToast(adding);
    sayImported(ok, failed);
    await refresh();
  }

  // Drag and drop anywhere on the view.
  let overlay: HTMLElement | null = null;
  let dragDepth = 0;
  // (Files brought over the window only: a book of the library dragged to a folder is not an import.)
  const bringsFiles = (e: DragEvent): boolean => !!e.dataTransfer?.types.includes('Files') && !e.dataTransfer.types.includes('text/kr-book');
  root.addEventListener('dragenter', (e) => { if (!bringsFiles(e)) return; e.preventDefault(); dragDepth++; if (!overlay) { overlay = h('div', { class: 'drop-overlay' }, t('dropHint')); document.body.appendChild(overlay); } });
  root.addEventListener('dragover', (e) => { if (bringsFiles(e)) e.preventDefault(); });
  root.addEventListener('dragleave', () => { if (overlay && --dragDepth <= 0) { dragDepth = 0; overlay?.remove(); overlay = null; } });
  root.addEventListener('drop', (e) => { e.preventDefault(); dragDepth = 0; overlay?.remove(); overlay = null; if (bringsFiles(e) && e.dataTransfer?.files.length) void doImport(e.dataTransfer.files); });

  takeLaunchFiles();

  // Back from a book opened from the search across books: that search opens again, as it was.
  void refresh().then(async () => {
    diagMark('usable');
    try { if (!sessionStorage.getItem('kr.searchReturn')) return; } catch { return; }
    const { takeReturn } = await import('../booksearch');
    const back = takeReturn();
    if (back && root.isConnected) void import('../ui/librarysearch').then((m) => m.librarySearchSheet(books, folders, activeFolder, back));
  });
  // A computer's keys over the library: Ctrl+A all the books shown, Ctrl+F the search, Delete the chosen ones (asked
  // first), Enter open the one chosen, Escape let go.
  const onKeys = (e: KeyboardEvent) => {
    if (!root.isConnected || document.querySelector('.sheet') || !document.documentElement.classList.contains('pc')) return;
    const el = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable) return;
    const mod = e.ctrlKey || e.metaKey; const k = e.key.toLowerCase();
    if (mod && k === 'a') { e.preventDefault(); if (!selecting) setSelecting(true); for (const b of sorted()) selected.add(b.id); renderGrid(); }
    else if (mod && k === 'f') { e.preventDefault(); search.focus(); }
    else if (e.key === 'Escape' && selecting) { e.preventDefault(); setSelecting(false); }
    else if (e.key === 'Delete' && selecting && selected.size) { e.preventDefault(); const del = bookActions().find(([, , , cls]) => cls === 'danger'); del?.[2](); }
    // (Ctrl+Z, Ctrl+Shift+Z / Ctrl+Y: src/ui/undo.ts, for the whole app.)
    // (P: pin or unpin what is chosen, or the card that has the focus — src/pins.ts.)
    else if (k === 'p' && !mod && !e.altKey && !e.shiftKey) {
      const card = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>('.book-grid > .book-card');
      if (selecting && selected.size) { e.preventDefault(); void togglePins(selectionItems()).then(() => setSelecting(false)); }
      else if (card?.dataset.book) { e.preventDefault(); void togglePins([P.pinBook(card.dataset.book)]); }
      else if (card?.dataset.series) { e.preventDefault(); void togglePins([P.pinSeries(card.dataset.series)]); }
      else if (card?.dataset.folder) { e.preventDefault(); void togglePins([P.pinFolder(card.dataset.folder)], P.placeMain); }
    }
    else if (e.key === 'Enter' && selecting && selected.size === 1) { e.preventDefault(); const id = [...selected][0]; setSelecting(false); navigate(`/read/${id}`); }
  };
  document.addEventListener('keydown', onKeys);
  // (Left: its listeners on the document and the window go with it — each visit otherwise added a set, and
  // kept the old view and its books alive.)
  const me = { renderGrid: () => renderGrid(), refresh: () => refresh() }; shown = me;
  (root as HTMLElement & { dispose?: () => void }).dispose = () => {
    if (shown === me) shown = null;
    gone = true; offPending?.(); offDownloads?.(); document.removeEventListener('keydown', onKeys); offSettings(); offBack(); clearTimeout(searchTimer); later.forEach((x) => clearTimeout(x)); gridMore?.disconnect(); offBusy(); window.removeEventListener('kr:books', booksChanged); clearTimeout(booksTimer);
    document.removeEventListener('kr:command', onCommand); window.removeEventListener('kr:library', onAsk);
    for (const ev of ['dragend', 'drop', 'pointerup', 'touchend', 'touchcancel'] as const) document.removeEventListener(ev, endDrag);
  };
  return root;
}
