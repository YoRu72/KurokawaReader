// The reading surface. Flow documents (EPUB, DOCX, TXT, …) are rendered one
// after another into a single scroll — that is what "read together" means —
// while PDFs get the page-based viewer.
import { markReading } from '../resume';
import { ensureStyle } from '../ui/lazycss';
import READER_CSS from '../styles/reader.lazy.css' with { type: 'text' };
// (The reading screen's styles: with this view, not with the library's — before anything of it is drawn.)
ensureStyle('kr-reader-css', READER_CSS as string);
import { diagOpen, diagLeaveIntent, diagEvent, diagBackHeld } from '../diag';
import { onBack, arrowBack } from '../ui/backstack';
import { readingKeys, refreshReadingKeys, swipeTurned, inSystemZone, overBook } from '../readkeys';
import { takeJump, setJump, type Jump } from '../jump';
export { setJump, type Jump };
import { h, icon, iconButton, toast, clear, throttle } from '../ui/dom';
import { nextQueued, getQueue } from '../ui/queue';
import { overscrollNext } from '../ui/overscroll';
import { nextVolume } from '../series';
import { attachRuler } from '../ui/ruler';
import { jumpBack } from '../ui/jumpback';
import { keepAboveBars, nextVolumePill } from '../ui/pill';
import { leaveToCaller } from '../native';
import { applyTypography, revertTypography } from '../ui/typography';
import { t, getLang, localDigits, countMinutes, countPages, formatPercent, openFailed } from '../i18n';
import { setOpenBook, looksByItself } from '../fontfind/open';
import { fontsSync } from '../fonts';
import { db, uid, stampAfter, type PdfNote, type PdfHighlight, type InkStroke, type Book, type Locator, type Bookmark, type Highlight, FAV_TAG } from '../db';
import { flowHandlerFor } from '../formats';
import type { FlowRender, ImageRef, TocItem } from '../formats/types';
import { normalizeForSearch, searchFormOf, wordsAround } from '../formats/types';
import { eachWay, flat, locate, tooShort, type Term, type Rules } from '../textmatch';
import { BLOCK_SELECTOR, groupLongChapter, setLazyRoot, ungroupChapter } from '../formats/shared';
import { applyTitleSettings, prepareFlow, stripChapterLabel } from '../formats/titles';
import { PdfViewer, type PdfSearchHit } from '../formats/pdf';
import { applySettings, applyChrome, getSettings, onSettingsChange, updateSettings, setActiveBook } from '../settings';
import { SidePanel } from '../ui/panel';
import { renderOptions } from '../ui/options';
import { createReadBar } from '../ui/readbar';
import { attachSelectionToolbar, wrapRange, findTextRange, findWhereItStood, textPlace, type Flat, colorDots, plainText, selecting } from '../ui/selection';
import { attachPdfSelection } from '../ui/pdfselect';
import { onLetters, pickedLines } from '../pdfwords';
import { openGallery } from './gallery';
const DOCK_KEY = 'kr.reader.dock';
/** A sideways swipe that turns the chapter (chapter by chapter, on a touch screen): the finger's direction decided once
 *  it has moved SLOP px — within LOCK_DEG degrees of the horizontal a swipe, else a scroll —; then it turns when it went
 *  `dist` px, or `flick` px at `speed` px/ms or more over its last VEL_MS ms ("Swipe sensitivity": low, normal, high);
 *  coming back at BACK_V px/ms or more at the end, it turns nothing. (Up to 0.61.1: 90 px and no more than 60 px
 *  up or down, whatever the speed.) */
export const SWIPE = { SLOP: 10, LOCK_DEG: 30, VEL_MS: 100, BACK_V: 0.3, low: { dist: 120, flick: 50, speed: 0.6 }, normal: { dist: 90, flick: 36, speed: 0.45 }, high: { dist: 60, flick: 24, speed: 0.3 } };
import { touchBook, coverUrl, shareBooks } from '../library';
import { navigate, back as goBackView, leaveView, parseRoute, viewBelow } from '../router';
import { ReadingTracker, countWords, countWordsAndChars } from '../stats';
import { showBookInfo } from '../ui/bookinfo';
import { snapNames } from '../booktitles';
import { renderTextCanvas, showSnapshot, quoteFirst, pictureNear, pictureOnByDefault, styledBlocks, pageSnap } from '../ui/textcard';
import { exportNotes, exportNotesAnki } from '../ui/exportnotes';
import { attachEdgeBrightness, attachPinchText } from '../ui/brightness';
import { attachTranslator } from '../ui/translator';
import { aiSpeak, aiTtsSupported, aiReady } from '../ai';
import { kittenReady, kittenSpeak, kittenCanRead } from '../kittentts';
import { hitRows, hitBar, enterSteps, type HitRows } from '../ui/searchhits';
import { takeJump as takeSearchJump, setReturn, soughtBy, type Jump as SearchJump, storedPages, storePages, partialPages, storePartialPages, storedHeadings, storeHeadings } from '../booksearch';
import { speakPassage, stopSpeech, speechLangOf, ttsAvailable, languageName, installVoices, queueSpeech, speakQueue } from '../tts';
import { attachFurigana, isJapanese } from '../furigana';
import { textRules, applyTextRules } from '../textrules';
import { attachPinyin } from '../readings';
import { readingAid } from '../ui/readingdict';
import { scheduleSync, markDeleted } from '../sync';
import { offerPutBack, offerNoteBack } from '../undoitems';
import { mountBars, moreList, type ActionRun } from '../ui/buttonbars';
import { buttonSheet } from '../ui/buttonsheet';
import { shareFile, saveImage, copyImage } from '../ui/share';
import { applyOrientation } from '../settings';
import { setImmersive, readingBars, keepAwake, toggleFullscreen, leaveFullscreen, isFullscreen, nativePlatform } from '../native';
import { onPhone, fits } from '../platform';
import type { HighlightColor } from '../ui/selection';
import { openSheet, askText } from '../ui/dom';
import { mainTerm, sameName } from '../ui/glossentry';
import { attachGlossMarks, type GlossMarks, type NameHit } from '../ui/glossmarks';

/** Whether the search keeps the last search (opened again, it shows it); asked by a switch in the search itself. */
const searchKeep = (): boolean => { try { return localStorage.getItem('kr.searchKeep') !== '0'; } catch { return true; } };
/** «Search in my books», from words picked in a book: the search across books, already running; Back comes to this book again. */
function searchMyBooks(text: string, from: string): void {
  // (Soft hyphens and direction marks are no part of a word, and a joiner does not part it: «می‌رود».)
  setReturn({ q: (text.replace(/[\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g, '').match(/[\p{L}\p{M}\p{N}\u200c\u200d]+/gu) ?? []).slice(0, 8).join(' ').slice(0, 120), scope: { kind: 'all' }, scroll: 0, shown: {}, from });
  navigate('/');
}
function keepToggle(onOff: () => void): HTMLElement {
  const box = h('input', { type: 'checkbox', checked: searchKeep(), onchange: (e: Event) => { const v = (e.target as HTMLInputElement).checked; try { localStorage.setItem('kr.searchKeep', v ? '1' : '0'); } catch { /* none */ } if (!v) onOff(); } }) as HTMLInputElement;
  return h('label', { class: 'search-keep' }, h('span', null, t('searchKeepLast')), h('span', { class: 'switch' }, box, h('i')));
}

interface OpenDoc {
  book: Book;
  wrapper: HTMLElement;      // .kr-doc
  render?: FlowRender;
  blocks: HTMLElement[];     // blocks currently visible (chapter mode shows one chapter)
  allBlocks: HTMLElement[];
  chapters: HTMLElement[];   // chapter sections (one entry = whole content when the format has none)
  chapter: number;
}

interface SearchHit { bookId: string; label: string; pct: number; before: string; match: string; after: string; range: Range }
/** A hit of the search across languages: the paragraph, its original and its translation, and where the words
 *  were found in either. */
interface PairHit { bookId: string; label: string; pct: number; block: HTMLElement; orig: string; tr?: string; inOrig: [number, number] | null; inTr: [number, number] | null }

/** Long contents (30 entries and more) with a field above them: only the entries that have every word typed are left. */
function findInContents(body: HTMLElement): void {
  const rows = [...body.querySelectorAll<HTMLElement>('.toc-list > li[class^="depth-"]')]; if (rows.length < 30) return;
  const none = h('p', { class: 'center', hidden: true }, t('noResults'));
  const input = h('input', { type: 'search', class: 'toc-find', placeholder: t('findChapter'), 'aria-label': t('findChapter'), oninput: () => {
    const words = searchFormOf(input.value.trim().toLowerCase()).split(/\s+/).filter(Boolean); let left = 0;
    for (const li of rows) { const said = words.length ? searchFormOf((li.querySelector('button')?.firstElementChild?.textContent ?? '').toLowerCase()) : ''; const on = words.every((w) => said.includes(w)); li.hidden = !on; if (on) left++; }
    none.hidden = left > 0;
    if (!words.length) body.querySelector('.current')?.scrollIntoView({ block: 'center' }); else body.scrollTop = 0;
  } }) as HTMLInputElement;
  body.prepend(input); body.append(none);
}

/** The top bar's arrow — and the phone's Back once nothing is open over the book —: out of the book, at once. To the book
 *  that it came from (another app, when it was opened from one in this run of the app), else to the book's own page or
 *  the library by the way back (src/router.ts back); and whatever may hold that — the book's page not fetched, a step
 *  back the browser does not take —, still on the book a moment later, the view beneath is put in its place. No gate,
 *  no "close what is open first": a tap on the arrow is a wish to leave. */
export function leaveBook(book: Book | undefined, many: boolean): void {
  if (book && !many && askVolumeBack(book.id)) return;
  diagLeaveIntent('top-back', true);
  if (book && leaveToCaller(book.id)) return;
  // (The reader on screen now: still there later — not another opened since — is what the check below looks at.)
  const view = document.querySelector('.reader-view');
  if (book && !many) void import('./book').then((m) => goBackView(m.wantsBookPage(book) ? `/book/${book.id}` : '/')).catch(() => goBackView('/'));
  else goBackView('/');
  window.setTimeout(() => { if (view?.isConnected && parseRoute().name === 'read') { diagEvent('backfix', { why: 'arrow' }); leaveView('/'); } }, LEAVE_CHECK_MS);
}
/* «Next volume» and the way back. The next volume opens in the place of the one ended (the way back does not grow: no
 * A → B → A → B … of volumes beneath each other), remembered for this session; the first Back of any kind from it — the
 * arrow, the phone's Back or gesture, Esc or the mouse's back button on a computer — asks where to: the volume before, at
 * the place it was left, or the main page; or stays. Chosen, the volume before opens in its place, no longer «come from»
 * anything: Back from it goes on down. */
const FROM_VOLUME = 'kr.fromVolume';
/** Open `toId` after `fromId` (its «Next volume», or scrolled on past its end when reading in order). */
export function goNextVolume(fromId: string, toId: string): void {
  diagLeaveIntent('next-book');
  try { sessionStorage.setItem(FROM_VOLUME, JSON.stringify({ from: fromId, to: toId })); } catch { /* the way back plain */ }
  navigate(`/read/${toId}`, true);
}
/** The volume `id` was opened after (by «Next volume»), else null. */
export function volumeBefore(id: string): string | null {
  try { const v = JSON.parse(sessionStorage.getItem(FROM_VOLUME) ?? 'null') as { from?: string; to?: string } | null; return v?.to === id && v.from ? v.from : null; } catch { return null; }
}
const forgetVolume = () => { try { sessionStorage.removeItem(FROM_VOLUME); } catch { /* none */ } };
/** Back from a volume opened by «Next volume»: the sheet asking where to (true: asked — the Back taken). One at a time. */
export function askVolumeBack(id: string): boolean {
  const from = volumeBefore(id); if (!from) return false;
  if (document.querySelector('.sheet.vol-back')) return true;
  diagBackHeld('volume');
  const sh = openSheet(t('back'), t('close'));
  sh.el.classList.add('vol-back'); sh.body.style.fontFamily = 'var(--font-ui)';
  void db.getBook(from).then((b) => { if (b && prev.isConnected) prev.querySelector('span')?.append(h('small', { dir: 'auto' }, b.title)); });
  const prev = h('button', { type: 'button', class: 'btn tonal vol-back-prev', 'data-icon': 'back', onclick: () => { sh.close(); forgetVolume(); diagLeaveIntent('prev-volume'); navigate(`/read/${from}`, true); } }, icon('back'), h('span', null, t('backToPrevVolume')));
  const home = h('button', { type: 'button', class: 'btn tonal vol-back-home', onclick: () => { sh.close(); forgetVolume(); diagLeaveIntent('top-back'); if (viewBelow() === '/') goBackView('/'); else navigate('/', true); } }, icon('library'), h('span', null, t('backToMainPage')));
  sh.body.append(h('div', { class: 'vol-back-list' }, prev, home));
  sh.actions.append(h('button', { type: 'button', class: 'btn small vol-back-stay', onclick: () => sh.close() }, t('stayHere')));
  return true;
}
/** How long the book may stay on screen after its arrow is tapped (ms): longer than the way back's own check. */
const LEAVE_CHECK_MS = 900;

export function readerView(ids: string[]): HTMLElement {
  const root = h('div', { class: 'view reader-view' });
  let disposed = false;
  const cleanups: (() => void)[] = [];
  // (A clean-up asked for once the reader is gone — a book closed while it was still opening — is done at once: kept
  // for later, it would never be done, and the book's keys and listeners would stay on the next screen.)
  const run = (fn: () => void) => { try { fn(); } catch (err) { console.error(err); } };
  const onDispose = (fn: () => void) => { if (disposed) run(fn); else cleanups.push(fn); };
  const gone = () => disposed;
  // (Marked open until it is left: an app ended under it opens it again — see src/resume.ts.)
  onDispose(markReading(ids));
  // "Back twice to leave a book": Back (the phone's button or gesture, a computer's mouse button or Alt+←) — once what
  // is open over the book is closed (src/ui/backstack.ts does that first) and a selection let go — shows a reminder
  // the first time; a second Back within 2 s leaves. The top bar's arrow does not come here: it leaves at once.
  let backAt = 0;
  onDispose(onBack((src) => {
    if (!getSettings().backTwiceLeave || src === 'arrow') return false;
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed && sel.anchorNode && root.contains(sel.anchorNode)) { sel.removeAllRanges(); diagBackHeld('selection'); return true; }
    if (Date.now() - backAt <= 2000) { backAt = 0; return false; }
    backAt = Date.now();
    diagBackHeld('twice');
    toast(t('backAgainToLeave'), 'info', 2000);
    return true;
  }));

  // (Come by «Next volume»: Back asks where to — before «Back twice», src/ui/backstack.ts asks the latest first.)
  if (ids.length === 1) onDispose(onBack(() => askVolumeBack(ids[0])));

  void (async () => {
    // (An earlier copy of the starter book is given its repaired text first: src/samples.ts.)
    const books = (await Promise.all(ids.map((id) => db.getBook(id).then((b) => (b?.fileName === 'maqamat-al-hariri.epub' ? import('../samples').then((m) => m.renewed(b)).catch(() => b) : b))))).filter((b): b is Book => !!b);
    if (disposed) return;
    if (!books.length) { diagLeaveIntent('missing'); diagEvent('err', { what: 'book missing' }); navigate('/', true); return; }
    // (A series kept in the library without its volumes opens on its source, where its volumes are.)
    if (books[0].format === 'series' && books[0].remote?.link) { diagLeaveIntent('series'); navigate(books[0].remote.link, true); return; }
    // (The opening timed for the Performance page — its kind and rounded size only: src/diag.ts.)
    // (Its first content on screen — or its failure — also told to the page: the «Opening…» screen of a file handed
    // over by another app goes then — src/native.ts.)
    const said = () => document.dispatchEvent(new CustomEvent('kr:book-shown'));
    const rec = diagOpen(books[0].format, books.length);
    const op: DiagOpen = { ...rec, shown: () => { rec.shown(); said(); }, placed: () => { rec.placed(); said(); }, failed: (what) => { rec.failed(what); said(); } };
    setActiveBook(books[0].id); onDispose(() => setActiveBook(null));
    if (books[0].format === 'anki') { const { mountAnki } = await import('./anki'); await mountAnki(root, books[0], onDispose); op.placed(); return; }
    if (books.every((b) => b.format === 'audio')) { const { mountAudio } = await import('./audio'); await mountAudio(root, books, onDispose); op.placed(); return; }
    // (A book of pictures alone — a CBZ, a zip of pictures, one picture — opens in the comic reader: src/views/comic.ts.
    // «Open comics the old way», for this version, keeps them in the flow reader as one scroll of pictures.)
    if (books.length === 1 && (books[0].format === 'cbz' || books[0].format === 'image') && !getSettings().comicOldWay) { const { mountComic } = await import('./comic'); await mountComic(root, books[0], onDispose, gone, op); return; }
    const pdfs = books.filter((b) => b.format === 'pdf');
    const flows = books.filter((b) => b.format !== 'pdf');
    if (pdfs.length && (flows.length || pdfs.length > 1)) toast(t('fmtPdf') + ' · ' + t('open'), 'info', 3000);
    if (pdfs.length && !flows.length) await mountPdf(root, pdfs[0], onDispose, gone, op);
    else await mountFlow(root, flows.length ? flows : pdfs, onDispose, gone, op);
  })().catch((err) => { console.error(err); document.dispatchEvent(new CustomEvent('kr:book-shown')); diagEvent('err', { what: 'open failed', name: (err as Error)?.name ?? typeof err }); diagLeaveIntent('error'); const lost = (err as { missing?: Book } | null)?.missing; if (lost) void import('../relink').then((m) => m.missingFile(lost));
    // (With nothing of the book on the screen, its page says why, and goes on saying it: «Loading…» stood there for good.)
    const wait = root.querySelector('#kr-loading'); if (wait) wait.replaceChildren(h('p', { role: 'alert' }, lost ? t('linkedFileMissing', { title: lost.title }) : openFailed(err))); else if (!lost) toast(openFailed(err), 'error', 6000);
  });

  (root as HTMLElement & { dispose?: () => void }).dispose = () => { if (disposed) return; disposed = true; cleanups.splice(0).forEach(run); };
  return root;
}

/* ------------------------------------------------------------------ */
/* Flow reader                                                         */
/* ------------------------------------------------------------------ */

type DiagOpen = ReturnType<typeof diagOpen>;
async function mountFlow(root: HTMLElement, books: Book[], onDispose: (fn: () => void) => void, gone: () => boolean = () => false, op?: DiagOpen): Promise<void> {
  const reader = h('div', { class: 'reader' });
  applySettings(reader); applyTitleSettings(reader, getSettings());
  /** A chapter's name as shown (its «Chapter 1:» left out when asked); stored names and matching use the name as it is. */
  const shownName = (name: string): string => (getSettings().hideChapterWord ? stripChapterLabel(name) : name);
  let programmatic = 0; // when the reader last scrolled by itself (restoring a place), so that is not taken for the person scrolling
  const syncChrome = () => { if (!reader.isConnected) { requestAnimationFrame(syncChrome); return; } const cs = getComputedStyle(reader); root.style.setProperty('--chrome-bg', cs.backgroundColor); root.style.setProperty('--chrome-fg', cs.color); document.querySelector('meta[name="theme-color"]')?.setAttribute('content', cs.backgroundColor); document.body.style.background = cs.backgroundColor; };
  onDispose(() => { document.body.style.background = ''; applyChrome(); });
  const syncComfort = () => {
    const st = getComputedStyle(reader); const warm = st.getPropertyValue('--r-warmth').trim(), dim = st.getPropertyValue('--r-dim-overlay').trim();
    root.style.setProperty('--r-warmth', warm); root.style.setProperty('--r-dim-overlay', dim);
    const el = root.querySelector<HTMLElement>('.reader-comfort'); if (el) { el.hidden = !(Number(warm) > 0 || Number(dim) > 0); el.dataset.warm = Number(warm) > 0 ? '1' : '0'; }
  };
  queueMicrotask(syncComfort);
  const flow = h('div', { class: 'reader-flow' });
  const scroll = h('div', { class: 'reader-scroll', tabindex: '0' }, flow);
  // (Pictures read ahead within this scroll, not the window — see setLazyRoot.)
  setLazyRoot(scroll); onDispose(() => setLazyRoot(null));
  const footerBar = h('i');
  const footerWhere = h('span', { class: 'where' });
  const footerPct = h('span', { class: 'pct' });
  const footer = h('div', { class: 'read-footer' }, footerWhere, h('div', { class: 'bar' }, footerBar), footerPct);
  // The reading bar (src/ui/readbar.ts), and the frame of the text as it is read with the chrome hidden — one page
  // (reader.css .read-frame): the bar's pages are counted in it, so they do not change when the chrome shows or hides.
  const bar = createReadBar(root, onDispose);
  const statusBar = bar.el;
  const frame = h('div', { class: 'read-frame', 'aria-hidden': 'true' });
  root.classList.add('flow-reader');
  const title = h('div', { class: 'title' });
  const panel = new SidePanel(root);

  // (Back: to the book's own page when the book opens on one, else the library.)
  const goBack = () => leaveBook(docs[0]?.book, docs.length > 1);
  // The top bar — the back arrow (always there), the buttons placed at its start, the title, those at its end — and
  // the M3 Expressive floating toolbar: what each holds is the reader's choice (src/readbuttons.ts), drawn below
  // once the reader's state is there (mountBars).
  // (The arrow is Back — src/ui/backstack.ts: what is open closes first —, and Back's last step leaves the book.)
  const backBtn = iconButton('back', t('back'), arrowBack(goBack));
  const topbar = h('header', { class: 'topbar' }, backBtn, title);
  const toolbar = h('nav', { class: 'float-toolbar', 'aria-label': t('more') });
  const moreBtn = iconButton('more', t('more'), () => openMore());
  // (On a computer the tools sit in the top bar with their names — see the styles —; a phone keeps the floating icons.)
  const named = (b: HTMLElement) => { const l = b.getAttribute('aria-label'); if (l && b.classList.contains('icon-btn') && !b.querySelector('.tb-label')) b.append(h('span', { class: 'tb-label' }, l)); return b; };
  reader.append(scroll);
  const chapterNav = h('nav', { class: 'chapter-nav', hidden: true });
  // A computer's page-turn arrows at the two sides of the text: shown while the mouse moves, gone when it rests.
  const arrow = (fwd: boolean) => h('button', { type: 'button', class: `page-arrow ${fwd ? 'next' : 'prev'}`, title: fwd ? t('nextPage') : t('prevPage'), 'aria-label': fwd ? t('nextPage') : t('prevPage'), onclick: () => turnPage(!fwd) }, icon(fwd ? 'chevronRight' : 'chevronLeft'));
  const arrows = [arrow(false), arrow(true)];
  let restT = 0; const awake = () => { root.classList.add('mouse-awake'); window.clearTimeout(restT); restT = window.setTimeout(() => root.classList.remove('mouse-awake'), 1800); };
  root.addEventListener('mousemove', awake); onDispose(() => window.clearTimeout(restT));
  reader.append(...arrows);
  root.append(topbar, reader, footer, statusBar, toolbar, frame, h('div', { class: 'reader-comfort', 'aria-hidden': 'true' }));
  // (The text ends above the floating toolbar while it shows: its height, for the styles.)
  // (…and, the toolbar at a side, its width: the text keeps clear of it.)
  { const tbObs = new ResizeObserver(() => { const hgt = toolbar.offsetHeight, w = toolbar.offsetWidth; if (hgt) root.style.setProperty('--tb-h', `${hgt}px`); if (w) root.style.setProperty('--tb-w', `${w}px`); }); tbObs.observe(toolbar); onDispose(() => tbObs.disconnect()); }
  // Where the toolbar stands and how it looks (reader.css [data-tb], [data-tblook]): «auto» is at the foot on a phone
  // and in the top bar on a computer ('inline').
  const placeToolbar = () => { const s = getSettings(); const at = s.toolbarAt === 'auto' || !s.toolbarAt ? (document.documentElement.classList.contains('pc') ? 'inline' : 'bottom') : s.toolbarAt; root.dataset.tb = toolbar.hidden ? 'none' : at; root.dataset.tblook = at === 'inline' ? 'pill' : s.toolbarLook === 'docked' ? 'docked' : 'pill'; };
  placeToolbar();
  syncChrome();
  panel.onClose = () => { try { localStorage.removeItem(DOCK_KEY); } catch { /* private mode */ } };
  { let was: string | null = null; try { was = localStorage.getItem(DOCK_KEY); } catch { /* private mode */ }
    if (was && SidePanel.canDock()) { const tab = was as 'toc'; const tm = window.setTimeout(() => { void whole.then(() => { if (root.isConnected && !panel.isOpen) openContents(tab); }); }, 900); onDispose(() => window.clearTimeout(tm)); } }
  const chapterMode = () => getSettings().readingMode !== 'continuous';
  const flowMode = () => getSettings().readingMode === 'flow';
  root.append(h('div', { class: 'center', id: 'kr-loading' }, h('div', { class: 'spinner' }), t('loading')));

  const docs: OpenDoc[] = [];
  // (The glossary's names in the text: found per chapter, marked with a dotted line, a tap on one opens its entry — made once the text's index is there.)
  let glossMarks: GlossMarks | null = null;
  let lastTracked: { doc: OpenDoc; block: number } | null = null;
  // Late-bound hooks so chapter navigation can run before the chrome helpers are defined.
  const hooks = { update: () => undefined as void, save: () => undefined as void };
  const chapterListeners: (() => void)[] = [];
  const translator = attachTranslator({
    root, scroll,
    blocks: () => docs.filter((d) => !d.wrapper.hidden).flatMap((d) => d.blocks.map((el) => ({ el, bookId: d.book.id }))),
    // (Each chapter's title and blocks worked out when asked for, not for every chapter at each call: the translator
    // asks for the list at open, and a book of hundreds of chapters cost the whole book's blocks times its chapters.)
    chapters: () => units().map((u, i) => { let label: string | undefined; return { get label() { return (label ??= chapterTitle(u) || `${localDigits(i + 1)}`); }, bookId: u.doc.book.id, get blocks() { return blocksOfUnit(u); } }; }),
    currentChapter: () => Math.max(0, currentUnitIndex()),
    onChapterChange: (fn) => chapterListeners.push(fn),
    bookTitle: (id) => docs.find((d) => d.book.id === id)?.book.title,
    bookInfo: (id) => { const b = docs.find((d) => d.book.id === id)?.book; return b ? { language: b.language, format: b.format } : undefined; },
  });
  onDispose(() => translator.dispose());
  let allImages: ImageRef[] = [];
  // (Caches the position helpers use — declared before the first book renders: a place saved or restored while
  // the book is still opening uses them.)
  const blockIdx = new WeakMap<OpenDoc, { of: HTMLElement[]; at: WeakMap<Element, number> }>();
  const anchorsOf = new Map<OpenDoc, Element[]>();
  let saveTimer: number | undefined; let savePending = false;
  let userScrolled = false;
  // (The place the reader last put the text at by itself — a place restored, a bookmark or a chapter gone to — and
  // when: a resize that comes right after holds to it; see «re-settled after a resize» below. Declared here, before
  // the first restore.)
  let placed: Locator | null = null; let placedAt = -1;
  // (A resize under way — «re-settled after a resize» below —: the place it holds. Declared here: a chapter turned by
  // the reader — readerTurn — makes the new chapter the place it holds, and may come before that part has run.)
  let burst: { since: number; reflowed: boolean } | null = null; let burstTimer = 0;
  // The place held — «held through layout changes» below: the block the reading is at and how far into it, kept by the
  // element itself (a book still being made has no whole-book numbers yet) and by its locator; set wherever the reader
  // put the text (a place restored, a chapter turned, a note gone to) and where a scroll of the reader's settled.
  // Until the reader scrolls again, every layout change the reader did not cause — a chapter made, a font come, a
  // picture decoded, a run of a long text laid out, the window or the zoom changed — puts the text back at it, and a
  // scroll with no input from the reader (the engine's) is neither taken for the reader's nor saved: put back too.
  // (Declared here, before the first restore.)
  // (`gap`: when the probe is above the block — in the room before a chapter's first block, between two paragraphs —, how
  // far above it, in pixels: a margin does not grow with the paragraph's height.)
  interface Hold { el: HTMLElement | null; offset: number; loc: Locator | null; at: number; gap?: number }
  let hold: Hold | null = null;
  // (When the window or the zoom last changed size — a window of SETTLE_GRACE ms after it in which a scroll with no
  // input is the engine's: a WKWebView moves the offset itself as it resizes —, when the reader last gave input — a
  // wheel, a touch, a press, a reading key, or an action of theirs that scrolls: a search hit, read-aloud, the
  // auto-scroll — and when a scroll was last taken for theirs.)
  let layoutAt = -1e9; let lastInputAt = -1e9; let lastUserScrollAt = -1e9; const SETTLE_GRACE = 1500;
  // (The scroll offset the scroll handler last saw: a layout change that finds it moved since knows a scroll is to come.)
  let seenTop = 0;
  // (The offset the reader last put the text at by itself, and when — `programmatic`: a scroll event that finds the
  // offset there is the reader's own placing; one that finds it elsewhere moved after it — the engine, or the reader.)
  let ownTop = -1;
  // (The offset the place held was taken or put at: a scroll event with no input measures from it how far the offset has
  // gone, against how far the text has.)
  let heldTop = 0;
  /** A scroll of the reader's still going on: an input within the second, a finger or the mouse held down, or a scroll of
   *  theirs within 300 ms (a fling goes on after the finger has left). */
  const recentInput = (now: number): boolean => now - lastInputAt < 1000 || pointerHeld || now - lastUserScrollAt < 300;
  let pointerHeld = false;
  /** Whether the place held still stands: the reader has not scrolled since it was held. */
  const holdValid = (): boolean => !!hold && lastUserScrollAt <= hold.at;
  /** Whether a scroll with no input now is the engine's: the place held, within SETTLE_GRACE of the window or the zoom
   *  changing size. (Not after a font or a picture came: a script's or a screen reader's scroll is no input either.) */
  const holdingNow = (now: number): boolean => holdValid() && !early && now - layoutAt < SETTLE_GRACE;
  /** The place to save while it is held (null: the reader has scrolled since, or it has no whole-book locator yet). */
  const heldLoc = (): Locator | null => (holdValid() && !early && hold?.loc ? hold.loc : null);
  /** An action of the reader's that scrolls the text (a search hit, read-aloud following, the auto-scroll, a page
   *  turned): its scroll is theirs — not put back, saved —, and their place is held where it settles. */
  // (Not held anew until its scroll has settled — the scroll events to come do that: a smooth scroll may not have
  // started yet. And it is the reader's own: restore's later passes at the open no longer take the text back.)
  const readerMoves = (): void => { lastInputAt = performance.now(); lastUserScrollAt = lastInputAt; userScrolled = true; };
  // Every scroll of the text this view makes goes through one of these two (tests/scrollsites.cjs checks it):
  /** A scroll on the reader's behalf — a page turned (a key, a volume key, a tap zone), a contents entry or a search hit
   *  gone to, read-aloud following, the auto-scroll —: theirs, never put back, saved. */
  const readerScroll = (to: { by?: number; top?: number; smooth?: boolean }): void => {
    readerMoves();
    if (to.top !== undefined) scroll.scrollTop = to.top;
    else if (to.smooth) scroll.scrollBy({ top: to.by ?? 0, behavior: 'smooth' });
    else scroll.scrollTop += to.by ?? 0;
  };
  /** The reader's own placing — a place restored or held, a chapter shown from its top or end —: not a scroll of the
   *  reader's (`programmatic`; the offset it left, `ownTop`). */
  const placeScroll = (to: { by?: number; top?: number }): void => {
    programmatic = performance.now();
    if (to.top !== undefined) scroll.scrollTop = to.top; else scroll.scrollTop += to.by ?? 0;
    ownTop = heldTop = scroll.scrollTop;
  };
  const openedAt = performance.now();
  // (A scroll with no input taken for the reader's, and what was held before it: when the window starts changing size
  // just after it — the engine moved the offset before telling of the resize —, it was the engine's after all.)
  let suspect: { at: number; hold: Hold | null; lastUser: number; userScrolled: boolean } | null = null;
  // (What the place-keeping did, for the engine test's report: the last few put-backs and why.)
  const placeLog = ((window as unknown as { __krPlaceLog?: unknown[] }).__krPlaceLog = []) as unknown[];
  const logPlace = (why: string, extra?: Record<string, unknown>) => { placeLog.push({ t: Math.round(performance.now() - openedAt), why, w: window.innerWidth, dpr: Math.round(devicePixelRatio * 1000) / 1000, top: Math.round(scroll.scrollTop), ...extra }); if (placeLog.length > 40) placeLog.splice(0, placeLog.length - 40); };
  // (The place asked for when the book was opened — a chapter tapped on a novel's page, a bookmark, a note: the
  // later passes of restore — fonts and pictures settling — go back to it, not to the place read last. Declared
  // here, before the first restore, which runs while the rest of this function waits on the book.)
  let asked: (() => void) | null = null;
  // A book of many chapters opened at the chapter read last, that chapter made first and the rest after (renderDoc,
  // firstChapter): while the rest are made the book is shown but not yet whole — `early` — and what needs the whole
  // book (the reader's actions) waits for `whole`.
  interface Plan { k: number; map: ChapterMap | null; block?: number; offset?: number }
  interface Early { doc: OpenDoc; plan: Plan; size: number; scrolled: boolean; applied: Set<string>; done?: boolean }
  let early = null as Early | null;
  let wholeDone: () => void = () => undefined; const whole = new Promise<void>((r) => { wholeDone = r; });
  let saveSoon = false;

  for (let i = 0; i < books.length; i++) {
    const book = books[i];
    const wrapper = h('section', { class: 'kr-doc', dataset: { book: book.id }, id: `doc-${book.id}` });
    const cover = coverUrl(book);
    if (books.length > 1) {
      wrapper.append(h('header', { class: 'kr-doc-head' }, h('span', { class: 'n' }, localDigits(i + 1)), cover ? h('img', { src: cover, alt: '' }) : null,
        h('div', null, h('div', { class: 't', dir: 'auto' }, book.title), book.author ? h('span', { class: 'a', dir: 'auto' }, book.author) : null)));
    }
    flow.append(wrapper);
    docs.push({ book, wrapper, blocks: [], allBlocks: [], chapters: [], chapter: 0 });
  }
  flow.append(chapterNav);

  // Reader state lives above the (slow) render loop so toolbar actions used while
  // a long book is still rendering never hit a temporal-dead-zone error.
  let searchHighlight: Highlight | undefined;
  let autoScrollRaf = 0;
  let autoHud: HTMLElement | null = null, unplaceHud: (() => void) | null = null;
  let speaking = false;
  let aiAudio: HTMLAudioElement | null = null;
  const aiQueue = new Map<string, Blob>();
  let sleepTimer = 0;

  // Every action of a flowing book (src/readbuttons.ts FLOW_ACTIONS), wherever the reader has put it: the top bar, the
  // toolbar, «More» — or nowhere (its key and its tap zone still do it: onKey, onCommand).
  const bookNow = () => currentLocator()?.doc.book ?? docs[0].book;
  const speakToggle = () => { if (speaking) stopSpeaking(); else { const cur = currentLocator(); if (cur) speak([], { doc: cur.doc, index: cur.loc.block ?? 0 }); } };
  const actions: Record<string, ActionRun> = {
    toc: { run: () => openContents('toc') },
    search: { run: () => openSearch() },
    images: { run: () => showGallery() },
    bookmark: { run: () => void addBookmark() },
    bookmarks: { run: () => openContents('bookmarks') },
    highlights: { run: () => openContents('highlights') },
    type: { run: () => openOptions() },
    translate: { run: () => translator.toggleUi() },
    glossary: { run: () => { const b = bookNow(); void import('../ui/aisheet').then((m) => m.aiSheet({ tab: 'glossary', book: { id: b.id, title: b.title } })); } },
    speak: { run: speakToggle, label: () => (speaking ? t('stopReading') : t('readAloud')), icon: () => (speaking ? 'stop' : 'speak') },
    scroll: { run: () => toggleAutoScroll() },
    speedReading: { run: () => void startSpeedReading() },
    sleepTimer: { run: () => sleepTimerSheet(), label: () => (sleepTimer ? t('sleepTimerOff') : t('sleepTimer')) },
    dayNight: { run: () => document.dispatchEvent(new CustomEvent('kr:command', { detail: 'dayNight' })) },
    fullscreen: { run: () => { void toggleFullscreen(root); } },
    readingBar: { run: () => updateSettings({ showStatusLine: !getSettings().showStatusLine }), label: () => (getSettings().showStatusLine ? t('hideReadingBar') : t('showReadingBar')) },
    info: { run: () => showInfo() },
    favorite: { run: () => void toggleFavorite(bookNow()), label: () => (bookNow().tags?.includes(FAV_TAG) ? t('unfavorite') : t('favorite')), icon: () => (bookNow().tags?.includes(FAV_TAG) ? 'heartFill' : 'heart') },
    exportNotes: { run: () => void exportNotes(bookNow()) },
    exportAnki: { run: () => void exportNotesAnki(bookNow()) },
    shareFile: { run: () => void shareBooks([bookNow().id]) },
    convertFile: { run: () => { const b = bookNow(); void import('../ui/convert').then((m) => m.convertSheet(b)); } },
    readInOrder: { run: () => void import('../ui/queue').then((m) => m.queueSheet(getQueue().length ? getQueue() : books.map((b) => b.id), { onChange: () => void findNext() })) },
    jumpToBook: { run: () => openContents('toc'), available: () => docs.length > 1 },
  };
  // (Asked for while the book's later chapters are still being made: done once they are — on the whole book.)
  for (const a of Object.values(actions)) { const run = a.run; a.run = () => { if (early) void whole.then(run); else run(); }; }
  const bars = mountBars({ kind: 'flow', root, topbar, back: backBtn, title, toolbar, toolbarBox: toolbar, more: moreBtn, actions, dress: named, after: () => placeToolbar() });
  bars.render();
  onDispose(onSettingsChange(() => { placeToolbar(); bars.render(); }));
  onDispose(() => bars.dispose());

  /** The start of an element's text — `el.textContent.slice(0, n)` — without making the whole of it. */
  function headText(el: Element, n: number): string {
    const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION); let out = '';
    for (let x = w.nextNode(); x && out.length < n; x = w.nextNode()) out += (x as CharacterData).data;
    return out.slice(0, n);
  }
  /** The blocks of a book's text (or of a part of it), in order: the units its places are counted in. */
  function blocksIn(el: Element): HTMLElement[] {
    return [...el.querySelectorAll<HTMLElement>(`${BLOCK_SELECTOR}, img`)].filter((b) => !b.closest('table') || b.tagName === 'TD' || b.tagName === 'TH');
  }
  /** Whether a chapter has text or a picture (`textContent.trim()` without building the chapter's whole text). */
  function hasContent(c: Element): boolean {
    const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_CDATA_SECTION);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (/\S/.test((n as CharacterData).data)) return true;
    return !!c.querySelector('img, svg, image, video');
  }
  /** The book's blocks, its chapters and the one shown (chapter by chapter), its text rules, typography and highlights:
   *  what the reader keeps of a book once its text is made — and again once the rest of its chapters are, for a book
   *  opened at a chapter first (`target`: the element whose chapter is shown; else the place read last). */
  /** Justified text's gaps made even (src/ui/smartjustify.ts, fetched only when the alignment asks for it): each book's
   *  text watched once; asked again (`again`) when what lays its lines out changed. */
  const justifyWatched = new WeakSet<HTMLElement>();
  let justifyKey = '', evener: typeof import('../ui/smartjustify') | null = null;
  const justified = () => !['start', 'center'].includes(getSettings().align);
  function justify(again = false, el?: HTMLElement): void {
    if (!justified()) return;
    const go = (m: typeof import('../ui/smartjustify')) => {
      evener = m; if (gone()) return;
      for (const e of [el, ...docs.map((d) => d.render?.element)]) if (e && !justifyWatched.has(e)) { justifyWatched.add(e); onDispose(m.watchJustify(e)); }
      if (again) m.rejudge();
    };
    if (evener) go(evener); else void import('../ui/smartjustify').then(go);
  }
  /** The lines of a screen of text from `from` on (`back`: up to it) settled before it is shown there. */
  const settleLines = (from: Element | null | undefined, back = false): void => { if (from && justified()) evener?.settleFrom(from, scroll.clientHeight, back); };
  /** … and, where the text ends within a screen of `from`, those above it that will be seen with it. */
  const settleAround = (from: Element): void => {
    settleLines(from);
    if (justified() && scroll.scrollHeight - scroll.scrollTop - from.getBoundingClientRect().top + scroll.getBoundingClientRect().top < scroll.clientHeight) settleLines(from, true);
  };
  function layDoc(doc: OpenDoc, target?: Element | null): void {
    const el = doc.render!.element;
    if (textRules().length) applyTextRules(el, doc.book.id);
    if (getSettings().bookFormat || getSettings().smartTypography) applyTypography(el);
    prepareFlow(el, doc.book.language, getLang());
    justify(false, el);
    doc.allBlocks = blocksIn(el);
    const all = [...el.querySelectorAll<HTMLElement>(':scope > .kr-chapter')];
    const sections = all.filter((c) => !c.classList.contains('kr-shell') && hasContent(c));
    doc.chapters = sections.length > 1 ? sections : [el];
    for (const c of sections.length ? sections : [el]) groupLongChapter(c, getSettings().publisherStyles);
    doc.chapter = 0;
    doc.blocks = doc.allBlocks;
    if (chapterMode() && doc.chapters.length > 1) {
      // Hide the other chapters before the first layout: laying out a whole book
      // just to show one chapter was most of the time a large EPUB took to open.
      let pb: Element | undefined;
      if (target !== undefined) pb = target ?? undefined;
      else { const p = doc.book.progress; pb = p && p.bookId === doc.book.id && p.block !== undefined ? doc.allBlocks[p.block] : undefined; }
      const idx = pb ? doc.chapters.findIndex((c) => c === pb || c.contains(pb!)) : -1;
      doc.chapter = Math.max(0, idx);
      doc.chapters.forEach((c, i) => { c.hidden = i !== doc.chapter; });
      doc.blocks = doc.allBlocks.filter((b) => doc.chapters[doc.chapter].contains(b));
    }
    // (Chapters not made yet are kept out of sight chapter by chapter — held; once made, one that is not a chapter of
    // the reader's — empty — is shown as it always was.)
    for (const c of all) {
      if (c.classList.contains('kr-shell')) { if (chapterMode()) { c.hidden = true; c.dataset.krHeld = '1'; } }
      else if (c.dataset.krHeld) { delete c.dataset.krHeld; if (!doc.chapters.includes(c)) c.hidden = false; }
    }
    applyHighlights(doc);
    glossMarks?.refresh();
  }
  /** The sizes of a book's chapters, kept on this device from its last opening (not synced, not backed up): each
   *  chapter's blocks in the order of its spine, and its direction — so it can open at its place with only the chapter
   *  there made (firstChapter). A guess only: the place is put right once the whole book is made. */
  interface ChapterMap { size: number; b: number[]; rtl: boolean }
  const MAPS = 'kr.chapterMaps';
  function readMap(id: string, size: number): ChapterMap | null {
    try { const m = (JSON.parse(localStorage.getItem(MAPS) ?? '{}') as Record<string, ChapterMap>)[id]; return m && m.size === size && Array.isArray(m.b) ? m : null; } catch { return null; }
  }
  function writeMap(doc: OpenDoc, size: number): void {
    const el = doc.render?.element; if (!el || doc.book.format !== 'epub') return;
    const all = [...el.querySelectorAll<HTMLElement>(':scope > .kr-chapter')]; if (all.length <= 6) return;
    const at = new Map<Element, number>(all.map((c, i) => [c, i])); const b = all.map(() => 0);
    for (const bl of doc.allBlocks) { let e: Element | null = bl; while (e && e.parentElement !== el) e = e.parentElement; const i = e ? at.get(e) : undefined; if (i !== undefined) b[i]++; }
    const map: ChapterMap = { size, b, rtl: !!doc.render?.rtl };
    try {
      const maps = JSON.parse(localStorage.getItem(MAPS) ?? '{}') as Record<string, ChapterMap>;
      const was = maps[doc.book.id]; if (was && JSON.stringify(was) === JSON.stringify(map)) return;
      delete maps[doc.book.id]; maps[doc.book.id] = map;
      const ids = Object.keys(maps); for (const id of ids.slice(0, Math.max(0, ids.length - 24))) delete maps[id];
      localStorage.setItem(MAPS, JSON.stringify(maps));
    } catch { /* full or private: opened whole next time */ }
  }
  /** The chapter (its place in the spine) a book of many chapters is opened at, made first with its neighbours, and the
   *  block there — or null: made whole first, as always (books read together, a jump asked for — a bookmark, a note, a
   *  search hit, the pictures —, a place this device cannot find without the whole book). */
  function firstChapter(doc: OpenDoc, size: number): Plan | null {
    if (docs.length !== 1 || doc.book.format !== 'epub') return null;
    try { if (sessionStorage.getItem('kr.jump') || sessionStorage.getItem('kr.searchJump') || sessionStorage.getItem('kr.openGallery') === doc.book.id) return null; } catch { return null; }
    const map = readMap(doc.book.id, size);
    const p = doc.book.progress;
    if (!p || p.bookId !== doc.book.id) return { k: 0, map };
    if (p.anchor) return null;
    if (p.block === undefined) return p.pct ? null : { k: 0, map };
    if (!map) return p.block === 0 ? { k: 0, map, block: 0, offset: p.offset } : null;
    let base = 0;
    for (let i = 0; i < map.b.length; i++) { if (p.block < base + map.b[i]) return { k: i, map, block: p.block - base, offset: p.offset }; base += map.b[i]; }
    return null;
  }
  /** The element a book made a chapter first opens at: the block of its place, else its chapter (null: the start). */
  function firstTarget(doc: OpenDoc, plan: Plan): HTMLElement | null {
    const el = doc.render!.element; const sec = document.getElementById(`${doc.book.id}-c${plan.k}`);
    if (plan.block !== undefined) { const b = plan.map ? (sec ? blocksIn(sec)[plan.block] : undefined) : blocksIn(el)[plan.block]; if (b) return b; }
    return plan.k > 0 && sec && el.contains(sec) ? sec : null;
  }
  /** Put the place back in a book made a chapter first (as scrollToLocator does, from the chapter's own blocks). */
  function placeFirst(doc: OpenDoc, plan: Plan): void {
    const target = firstTarget(doc, plan); settleLines(target ?? doc.chapters[doc.chapter]);
    if (!target || plan.block === undefined) return;
    programmatic = performance.now();
    const sr = scroll.getBoundingClientRect(); const r = target.getBoundingClientRect();
    placeScroll({ by: r.top - sr.top - 8 + (plan.offset ?? 0) * r.height });
    hold = { el: target, offset: plan.offset ?? 0, loc: null, at: performance.now() };
  }
  /** Hold the block at the top of the reading area (the reader's probe, 8 px down), found by its place on the screen —
   *  so a book still being made, whose blocks have no whole-book numbers yet, is held too. */
  function holdAtProbe(within: Element): void {
    const sr = scroll.getBoundingClientRect(); const y = sr.top + 8;
    for (const dy of [0, 10, 20, 32]) for (const x of [0.5, 0.25, 0.75]) {
      const hit = document.elementFromPoint(sr.left + sr.width * x, y + dy)?.closest<HTMLElement>(`${BLOCK_SELECTOR}, img`);
      if (hit && within.contains(hit)) { const r = hit.getBoundingClientRect(); hold = y < r.top ? { el: hit, offset: 0, gap: r.top - y, loc: null, at: performance.now() } : { el: hit, offset: (y - r.top) / Math.max(1, r.height), loc: null, at: performance.now() }; return; }
    }
  }
  /** Hold the place being read now (its block and offset, and its locator). */
  function holdHere(): void {
    const c = currentLocator(true); if (!c) return;
    const el = c.doc.allBlocks[c.loc.block ?? -1] ?? null;
    // (The offset as it is, not kept within the block: a chapter shown from its top has room above its first block —
    // the probe above it, a negative offset — and held at 0 it would be scrolled down into that room.)
    let offset = c.loc.offset ?? 0, gap: number | undefined;
    if (el) { const r = el.getBoundingClientRect(); const y = scroll.getBoundingClientRect().top + 8; if (y < r.top) { offset = 0; gap = r.top - y; } else if (r.height > 0) offset = (y - r.top) / r.height; }
    hold = { el, offset, loc: c.loc, at: performance.now(), gap }; heldTop = scroll.scrollTop;
  }
  /** How far, in pixels, the text at the place held stands from where it was held (null: it is not on the page shown). */
  function holdDrift(): number | null {
    const el = hold?.el; if (!hold || !el?.isConnected || !el.getClientRects().length) return null;
    const sr = scroll.getBoundingClientRect(); const r = el.getBoundingClientRect();
    return r.top - sr.top - 8 - (hold.gap ?? 0) + hold.offset * r.height;
  }
  /** The text put back at the place held — the same block at the same offset — when it has moved (false: it had not, or
   *  its chapter is not the one shown). */
  function putHold(why: string): boolean {
    const hd = hold; if (!hd || !reader.isConnected) return false;
    if (hd.el?.isConnected) {
      const el = hd.el; const d = holdDrift();
      if (d === null) return false;
      if (Math.abs(d) < 1) { heldTop = scroll.scrollTop; return false; }
      const from = scroll.scrollTop; placeScroll({ by: d });
      logPlace(why, { by: Math.round(d), from: Math.round(from), held: hd.loc?.block ?? (el.textContent ?? '').trim().slice(0, 14) });
      return true;
    }
    // (Its element gone — the book made again —: by its locator.)
    if (!hd.loc) return false;
    const c = currentLocator();
    if (c && c.loc.bookId === hd.loc.bookId && c.loc.block === hd.loc.block && Math.abs((c.loc.offset ?? 0) - (hd.loc.offset ?? 0)) <= 0.02) return false;
    logPlace(`${why} (by its locator)`); scrollToLocator(hd.loc);
    return true;
  }
  /** The place in a book still being made, from its chapters' sizes kept (only when the chapter read agrees with them):
   *  saved if the app is hidden or the book left before it is whole. */
  function earlyLocator(): Locator | null {
    const e = early; const map = e?.plan.map; if (!e || !map) return null;
    const blocks = e.doc.blocks; const sr = scroll.getBoundingClientRect(); if (!blocks.length || sr.height < 40) return null;
    let lo = 0, hi = blocks.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (blocks[m].getBoundingClientRect().bottom - sr.top <= 8) lo = m + 1; else hi = m; }
    const block = blocks[lo]; const sec = block.closest<HTMLElement>('.kr-chapter'); const i = Number(/-c(\d+)$/.exec(sec?.id ?? '')?.[1] ?? NaN);
    if (!sec || !(i >= 0) || i >= map.b.length) return null;
    const own = blocksIn(sec); if (own.length !== map.b[i]) return null;
    let base = 0; for (let j = 0; j < i; j++) base += map.b[j];
    const total = map.b.reduce((a, x) => a + x, 0); const r = block.getBoundingClientRect();
    const offset = Math.min(1, Math.max(0, (sr.top + 8 - r.top) / Math.max(1, r.height))); const at = base + own.indexOf(block);
    return { bookId: e.doc.book.id, block: at, offset, pct: total ? Math.min(1, (at + offset) / total) : 0 };
  }

  async function renderDoc(doc: OpenDoc, quick = false): Promise<void> {
    const handler = flowHandlerFor(doc.book.format);
    const t0 = performance.now();
    const file = await db.getFile(doc.book.id);
    performance.measure('kr:getFile', { start: t0 });
    if (doc === docs[0] && file) op?.size('bytes', file.size);
    if (!handler || !file) { if (doc === docs[0]) op?.failed(file ? 'unsupported' : 'file missing'); const lost = !file && !!doc.book.source; doc.wrapper.append(h('p', { class: 'kr-content' }, lost ? t('linkedFileMissing', { title: doc.book.title }) : t('unsupportedFormat')));
      // (The file moved: chosen again, it is this book's, and the book opens where it was.)
      if (lost) doc.wrapper.append(h('button', { type: 'button', class: 'btn primary find-file-btn', onclick: () => void import('../relink').then((m) => m.findFileFor(doc.book, () => location.reload())) }, icon('import'), t('findFile')));
      return; }
    // (A book of many chapters opened where it was read: that chapter made first — firstChapter.)
    const plan = quick ? firstChapter(doc, file.size) : null;
    const ctx = { bookId: doc.book.id, bookTitle: doc.book.title, publisherStyles: getSettings().publisherStyles, id: (s: string) => `${doc.book.id}-${s}`, ...(plan ? { first: plan.k, rtl: plan.map?.rtl } : {}) };
    try {
      doc.render?.dispose();
      doc.wrapper.querySelector('.kr-content')?.remove();
      const t1 = performance.now();
      doc.render = await handler.render(file, ctx);
      performance.measure('kr:render', { start: t1 });
      const t2 = performance.now();
      doc.wrapper.append(doc.render.element);
      // (The reader's text rules — a watermark taken out, a name respelt — on the text, and on chapters that
      // come later.)
      { const el = doc.render.element; const id = doc.book.id; el.addEventListener('kr-content-changed', () => { if (textRules().length) applyTextRules(el, id); }); }
      // (Chapters that come after the book opened — a novel's, fetched as read — are blocks of it too: read aloud,
      // counted, found, their place kept; laid out as the rest.)
      { const d = doc; const el = doc.render.element; el.addEventListener('kr-content-changed', (ev) => {
        if (d.render?.element !== el) return;
        if (getSettings().bookFormat || getSettings().smartTypography) applyTypography(((ev as CustomEvent<{ el?: Element }>).detail?.el) ?? el);
        d.allBlocks = blocksIn(el);
        d.blocks = chapterMode() && d.chapters.length > 1 ? d.allBlocks.filter((b) => d.chapters[d.chapter]?.contains(b)) : d.allBlocks;
        allImages = docs.flatMap((x) => x.render?.images ?? []);
      }); }
      if (doc.render.rest && plan) { early = { doc, plan, size: file.size, scrolled: false, applied: new Set() }; layDoc(doc, firstTarget(doc, plan)); }
      else { layDoc(doc); if (docs.length === 1 && doc.book.format === 'epub') { const d = doc, size = file.size; window.setTimeout(() => { if (d.render?.element.isConnected) writeMap(d, size); }, 2000); } }
      performance.measure('kr:dom', { start: t2 });
    } catch (err) {
      console.error(err);
      if (doc === docs[0]) op?.failed((err as Error)?.name ?? 'error');
      const msg = String((err as Error)?.message ?? err);
      // (A file that came broken — its zip with no end, cut short — fetched again from where it came, into
      // this same book: its place and notes kept.)
      const broken = /central directory|corrupted zip|end of data|invalid (zip|signature)|is this a zip/i.test(msg);
      const { canRefetch } = await import('../sources/refetch');
      if (broken) {
        const box = h('div', { class: 'kr-content broken-file' }, h('p', null, t('fileBroken')));
        if (canRefetch(doc.book)) {
          const btn = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('downloadAgain')) as HTMLButtonElement;
          btn.addEventListener('click', async () => {
            btn.disabled = true;
            try {
              const { refetchBook } = await import('../sources/refetch');
              await refetchBook(doc.book, (pct) => { btn.replaceChildren(icon('download'), `${t('downloadAgain')} · ${formatPercent(pct)}`); });
              toast(t('downloadedAgain', { title: doc.book.title }), 'info', 4000);
              const fresh = await db.getBook(doc.book.id); if (fresh) doc.book = fresh;
              box.remove(); await renderDoc(doc);
              if (doc === docs[0]) restore();
            } catch (e) { btn.disabled = false; btn.replaceChildren(icon('download'), t('downloadAgain')); toast(String((e as Error)?.message ?? e), 'error', 5000); }
          });
          box.append(btn);
        }
        doc.wrapper.append(box);
      } else doc.wrapper.append(h('p', { class: 'kr-content' }, openFailed(msg)));
    }
  }

  // Render books in order so the first one appears quickly.
  // (Opened at the book read last: it is the one whose place is put back once it is on the page.)
  const lastRead = latestDoc();
  // (Continuous reading's styles from the start — chapters away from the screen not laid out —, not only once the book
  // is set up: the first place put back laid out every chapter before it.)
  scroll.classList.toggle('reader-continuous', !chapterMode());
  justify();
  for (const doc of docs) {
    await renderDoc(doc, true);
    // (Closed while it was opening: nothing more is set up — no keys, no listeners, no place saved.)
    if (gone()) { docs.forEach((d) => d.render?.dispose()); return; }
    if (doc === docs[0]) { root.querySelector('#kr-loading')?.remove(); if (op) { if (early?.doc !== doc) op.size('paras', doc.allBlocks.length); op.shown(); } }
    if (doc === docs[0] || doc === lastRead) { const tr = performance.now(); if (early?.doc === doc) { if (chapterMode()) renderChapterNav(); placeFirst(doc, early.plan); } else restore(); performance.measure('kr:restore', { start: tr }); if (doc === lastRead) op?.placed(); }
  }
  // A book opened at a chapter made first: shown now, its other chapters made in slices between frames (the reader
  // may read and scroll meanwhile), then the whole book's blocks, chapters and highlights taken as for a book made
  // whole — the place read meanwhile kept — before the rest of the reader is set up.
  if (early) {
    const e = early;
    // (Moved by the reader — a touch, the wheel, a key, then a scroll —, not by the page settling: lines a little taller
    // once a font has loaded move the scroll too.)
    let touched = false; const onInput = () => { touched = true; lastInputAt = performance.now(); };
    // (The reader's scroll: once it has stopped, the place they stopped at is the one held while the rest is made —
    // chapters made above it, taller or shorter than the room kept for them, do not move their text on an engine with no
    // scroll anchoring (WebKit).)
    let markTimer = 0;
    // (Not the reader's own placing, told by where it left the text: by the time alone, a scroll of theirs in the moment
    // after it was not taken for theirs, and was undone once the book was whole.)
    const onScroll = () => {
      if (Math.abs(scroll.scrollTop - ownTop) <= 2) return;
      if (touched) { e.scrolled = true; lastUserScrollAt = performance.now(); window.clearTimeout(markTimer); markTimer = window.setTimeout(() => { if (early === e && !gone()) holdAtProbe(e.doc.render!.element); }, 250); }
    };
    // (Hidden or left before it is whole: the place read meanwhile saved, from the chapters' sizes kept.)
    const keep = () => { if (!e.scrolled || e.done) return; const loc = earlyLocator(); if (!loc) return; e.doc.book.progress = loc; void db.updateBook(e.doc.book.id, (b) => { b.progress = loc; b.progressAt = stampAfter(b.progressAt); }); };
    const onHidden = () => { if (document.visibilityState === 'hidden') keep(); };
    const inputs = ['touchstart', 'wheel', 'pointerdown', 'keydown'] as const;
    // (The page settling — fonts, pictures — before the reader has moved: the place put back again, as restore's later
    // passes do for a book made whole.)
    // (Once the reader has scrolled: the place they stopped at, as the rest is made around it.)
    const settle = new ResizeObserver(() => {
      if (early !== e || gone()) return;
      if (!touched && !e.scrolled) placeFirst(e.doc, e.plan);
      else if (e.scrolled && hold && hold.at > lastUserScrollAt) putHold('early: a chapter made');
    });
    settle.observe(e.doc.render!.element);
    for (const c of e.doc.render!.element.querySelectorAll(':scope > .kr-chapter')) settle.observe(c);
    scroll.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('pagehide', keep); document.addEventListener('visibilitychange', onHidden);
    for (const ev of inputs) root.addEventListener(ev, onInput, { passive: true, capture: true });
    const unwatch = () => { settle.disconnect(); window.clearTimeout(markTimer); scroll.removeEventListener('scroll', onScroll); window.removeEventListener('pagehide', keep); document.removeEventListener('visibilitychange', onHidden); for (const ev of inputs) root.removeEventListener(ev, onInput, { capture: true }); };
    onDispose(() => { keep(); unwatch(); });
    // (The fonts loaded meanwhile — the lines a little taller or shorter —: the place put back again, as restore does
    // for a book made whole, unless the reader has moved.)
    void document.fonts.ready.then(() => { if (early === e && !touched && !e.scrolled && !gone()) placeFirst(e.doc, e.plan); });
    const t3 = performance.now();
    const made = await e.doc.render!.rest!().catch((err: unknown) => { console.error(err); return false; });
    performance.measure('kr:rest', { start: t3 });
    if (gone()) { unwatch(); docs.forEach((d) => d.render?.dispose()); return; }
    onScroll();   // (a scroll of theirs whose event is still to come: it was undone)
    if (!made) {
      // (The rest could not be made: the book made whole, as it always was, and put at its place.)
      if (e.scrolled) keep();
      e.done = true; unwatch(); early = null;
      await renderDoc(e.doc);
      if (gone()) { docs.forEach((d) => d.render?.dispose()); return; }
      restore();
    } else {
      const shown = chapterMode() ? (e.doc.chapters.length > 1 ? e.doc.chapters[e.doc.chapter] : firstTarget(e.doc, e.plan)) : undefined;
      e.done = true;
      layDoc(e.doc, shown);
      unwatch();
      early = null;
      if (e.scrolled) { userScrolled = true; const c = currentLocator(true); if (c) { c.doc.book.progress = c.loc; saveSoon = true; } }
    }
    op?.size('paras', e.doc.allBlocks.length);
    { const d = e.doc, size = e.size; window.setTimeout(() => { if (d.render?.element.isConnected) writeMap(d, size); }, 2000); }
  }
  wholeDone();
  const tPost = performance.now();
  root.querySelector('#kr-loading')?.remove();
  // Opened from a search across books: at the found passage, marked. (Run once the rest of this function has set up the
  // search — the index and the block numbers are declared further down.)
  let setUp: () => void = () => undefined; const ready = new Promise<void>((r) => { setUp = r; });
  {
    const sj = takeSearchJump(docs[0].book.id);
    if (sj) void ready.then(async () => {
      const content = docs[0].render?.element, chapter = content?.querySelectorAll<HTMLElement>(':scope > .kr-chapter')[sj.unit] ?? content;
      if (!chapter) return;
      let ix = chapterIndex(chapter, performance.now() + 12);
      while (!ix) { await yieldToPage(); if (!reader.isConnected) return; ix = chapterIndex(chapter, performance.now() + 12); }
      // (Those very words, by what stands round them — never another place that has them, nor another word.)
      const at = locate(ix.text!, sj);
      if (at) { const { range } = rangeIn(ix, at[0], at[1], ix.starts, formPlaces(ix)); goToHit(range); void hitsRound(sj, range); return; }
      back.remember(); revealElement(chapter); readerMoves();
      requestAnimationFrame(() => { settleLines(chapter, true); settleLines(chapter); readerScroll({ by: chapter.getBoundingClientRect().top - scroll.getBoundingClientRect().top }); scheduleSave(); });
      toast(t('searchPlaceGone'), 'info', 5000);
    });
  }
  allImages = docs.flatMap((d) => d.render?.images ?? []);
  // Furigana for Japanese books (readings generated on the device; the setting shows/hides them).
  // (The first 4,000 letters of each book, not its whole text made into one string to cut them from — megabytes.)
  const heads = docs.map((d) => headText(d.wrapper, 4000));
  const sample = heads.join('\n');
  const isJa = docs.some((d, i) => isJapanese(heads[i], d.book.language));
  const isZh = !isJa && (/[\u4e00-\u9fff]/.test(sample) || docs.some((d) => /^zh/i.test(d.book.language ?? '')));
  const isKo = !isJa && !isZh && /[\uac00-\ud7af]/.test(sample);
  scroll.classList.toggle('cjk-book', isJa || isZh || isKo);
  if (isJa || isZh || isKo) scroll.dataset.cjk = isJa ? 'ja' : isZh ? 'zh' : 'ko';
  // (Readings need a dictionary on the device: when it is not there a notice offers the download, and the readings
  // appear in the open book as soon as it has come — src/ui/readingdict.ts.)
  if (isZh) {
    // Pinyin above the characters of Chinese books (same switch as furigana).
    const aid = readingAid('zh', (onError) => attachPinyin(scroll, () => docs.filter((d) => !d.wrapper.hidden).flatMap((d) => d.blocks), onError));
    aid.start();
    chapterListeners.push(() => aid.refresh());
    onDispose(() => aid.dispose());
  }
  if (isJa) {
    const aid = readingAid('ja', (onError) => attachFurigana(scroll, () => docs.filter((d) => !d.wrapper.hidden).flatMap((d) => d.blocks), onError));
    aid.start();
    chapterListeners.push(() => aid.refresh());
    onDispose(() => aid.dispose());
  }
  // Fade pictures in as they decode rather than letting them pop.
  flow.querySelectorAll('img').forEach((img) => { if (img.complete && img.naturalWidth) return; img.decoding = 'async'; img.classList.add('kr-img-pending'); const done = () => img.classList.remove('kr-img-pending'); img.addEventListener('load', done, { once: true }); img.addEventListener('error', () => { if (img.getAttribute('src')) { img.classList.remove('kr-img-pending'); img.classList.add('kr-img-failed'); } }); });
  books.forEach((b) => void touchBook(b.id));
  void applyOrientation();
  onDispose(readingBars(root, getSettings().hideSystemBars));
  keepAwake(getSettings().keepAwake);
  onDispose(() => keepAwake(false));
  // Reading statistics: words per block, tracked as the reader scrolls past them.
  const wordsOf = new WeakMap<HTMLElement, number>();
  const wordCount = (b: HTMLElement): number => { let w = wordsOf.get(b); if (w === undefined) { w = b.tagName === 'IMG' ? 0 : countWords(b.textContent ?? ''); wordsOf.set(b, w); } return w; };
  type Idle = Window & { requestIdleCallback?: (cb: (d: { timeRemaining(): number }) => void, o?: { timeout: number }) => number };
  const trackers = new Map<OpenDoc, ReadingTracker>();
  for (const doc of docs) {
    // (The words of every block are counted after the book is on screen, in idle moments: a big book has
    // tens of thousands of blocks, and the count used to hold the opening for seconds.)
    const tr = new ReadingTracker(doc.book, () => currentLocator()?.doc === doc, doc.book.stats?.bookWords, doc.book.stats?.bookChars);
    tr.start();
    trackers.set(doc, tr);
    // (A book counted once is not counted again: the totals are kept with it.)
    if (doc.book.stats?.bookWords != null && doc.book.stats?.bookChars != null) continue;
    let i = 0, total = 0, chars = 0; let gone = false; onDispose(() => { gone = true; });
    const step = (deadline?: { timeRemaining(): number }) => {
      if (gone) return;
      // Only while the browser has nothing else to do — never into a frame that is scrolling.
      const until = performance.now() + (deadline ? Math.min(12, deadline.timeRemaining() - 1) : 6);
      for (; i < doc.allBlocks.length && (i & 15 || performance.now() < until); i++) {
        const b = doc.allBlocks[i]; if (b.tagName === 'IMG') { wordsOf.set(b, 0); continue; }
        const [w, c] = countWordsAndChars(b.textContent ?? ''); wordsOf.set(b, w); total += w; chars += c;
      }
      if (i < doc.allBlocks.length) { const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(step, { timeout: 2000 }); else window.setTimeout(step, 32); }
      else tr.setTotals(total, chars);
    };
    window.setTimeout(step, 1200);
  }
  const trackProgress = () => {
    const cur = currentLocator();
    if (!cur) return;
    const tr = trackers.get(cur.doc); const blocks = cur.doc.allBlocks;
    const block = cur.loc.block ?? 0;
    let passed = 0;
    if (lastTracked && lastTracked.doc === cur.doc && block > lastTracked.block && block - lastTracked.block < 60) for (let i = lastTracked.block; i < block; i++) passed += wordCount(blocks[i]);
    tr?.advance(passed, cur.loc.pct);
    lastTracked = { doc: cur.doc, block };
  };
  onDispose(() => { trackers.forEach((tr) => void tr.stop()); });
  // The eye-rest reminder: every so many minutes with the book open on screen.
  { let read = 0, last = Date.now(); const tick = window.setInterval(() => { const n = getSettings().eyeRestMinutes; const now = Date.now(); if (!document.hidden) read += now - last; last = now; if (n && read >= n * 60000) { read = 0; toast(t('eyeRestNow'), 'info', 8000); } }, 15000); onDispose(() => window.clearInterval(tick)); }
  // Mobile systems may kill the app without warning: flush position and statistics when the page hides.
  // (Saved there and then: a timer set now would not run in an app the system has stopped.)
  const flushAll = () => { if (savePending) { window.clearTimeout(saveTimer); void saveProgress(); } trackers.forEach((tr) => void tr.save()); };
  // (Taken away with the reader: a closed book's would otherwise stay in memory and still save its place.)
  const onHide = () => { if (document.visibilityState === 'hidden') flushAll(); };
  window.addEventListener('pagehide', flushAll); document.addEventListener('visibilitychange', onHide);
  onDispose(() => { window.removeEventListener('pagehide', flushAll); document.removeEventListener('visibilitychange', onHide); });
  if (books.length > 1) toast(t('openedTogether', { n: books.length }));
  performance.measure('kr:post', { start: tPost });
  const tR2 = performance.now();
  restore();
  performance.measure('kr:restore2', { start: tR2 });
  // Images loading above the saved position shift the layout; settle a few times.
  [400, 1200, 2500].forEach((ms) => setTimeout(() => { if (!userScrolled) restore(); }, ms));
  void document.fonts.ready.then(() => {
    if (!reader.isConnected) return;
    // (A long text's runs not laid out yet take the height measured on its first one, in the fonts now loaded — the
    // book's length, and so its pages on the reading bar, right from the start: sizeRuns.)
    for (const d of docs) if (d.render) sizeRuns(d.render.element);
    if (!userScrolled) restore();
  });

  /* ---------- chapter mode ---------- */
  interface Unit { doc: OpenDoc; el: HTMLElement; index: number }
  function units(): Unit[] { return docs.flatMap((doc) => doc.chapters.map((el, index) => ({ doc, el, index }))); }
  /** A unit's blocks: every block of the book sorted into its chapter in one pass (each one's chapter found by walking
   *  up from it), kept until the book's blocks or chapters are made again. */
  const unitBlocks = new WeakMap<OpenDoc, { all: HTMLElement[]; chapters: HTMLElement[]; by: HTMLElement[][] }>();
  function blocksOfUnit(u: Unit): HTMLElement[] {
    let c = unitBlocks.get(u.doc);
    if (!c || c.all !== u.doc.allBlocks || c.chapters !== u.doc.chapters) {
      const ix = new Map(u.doc.chapters.map((el, i) => [el as Element, i]));
      const by = u.doc.chapters.map(() => [] as HTMLElement[]);
      for (const b of u.doc.allBlocks) for (let e: Element | null = b; e; e = e.parentElement) { const i = ix.get(e); if (i !== undefined) { by[i].push(b); break; } }
      c = { all: u.doc.allBlocks, chapters: u.doc.chapters, by }; unitBlocks.set(u.doc, c);
    }
    return c.by[u.index] ?? [];
  }
  function chapterTitle(u: Unit): string {
    const toc = u.doc.render?.toc ?? [];
    const hit = toc.find((item) => { const el = document.getElementById(item.anchor); return !!el && (el === u.el || u.el.contains(el)); });
    return (u.el.querySelector('h1, h2, h3')?.textContent?.trim() || hit?.label || '').trim();
  }
  function currentUnitIndex(): number {
    const cur = currentLocator();
    const list = units();
    const doc = cur?.doc ?? docs[0];
    return Math.max(0, list.findIndex((u) => u.doc === doc && u.index === doc.chapter));
  }
  function applyLayoutMode(): void {
    const on = chapterMode();
    scroll.classList.toggle('reader-continuous', !on);
    for (const doc of docs) {
      const multi = doc.chapters.length > 1;
      doc.chapters.forEach((c, i) => { c.hidden = on && multi && i !== doc.chapter; });
      doc.blocks = on && multi ? doc.allBlocks.filter((b) => doc.chapters[doc.chapter].contains(b)) : doc.allBlocks;
      doc.wrapper.hidden = false;
    }
    if (on && docs.length > 1) {
      // One book at a time: the others are hidden until the chain reaches them.
      const k = currentUnitIndex(); const u = units()[k];
      for (const doc of docs) doc.wrapper.hidden = doc !== u?.doc;
    }
    renderChapterNav();
  }
  function renderChapterNav(): void {
    clear(chapterNav);
    const list = units();
    chapterNav.hidden = !chapterMode() || list.length <= 1;
    if (chapterNav.hidden) return;
    const k = currentUnitIndex();
    const prev = list[k - 1], next = list[k + 1];
    if (flowMode()) {
      // Scroll-on mode: no buttons, just a hint that pulling past the end goes on.
      chapterNav.classList.add('flow');
      chapterNav.append(h('div', { class: 'cn-pull', dir: 'auto' }, h('div', { class: 'spinner small' }), h('span', null, next ? `${t('pullForNext')} · ${shownName(chapterTitle(next))}`.replace(/ · $/, '') : t('endOfBook'))));
      return;
    }
    chapterNav.classList.remove('flow');
    // (Pressed while the book's later chapters are still being made: done once they are, to the same chapter.)
    const go = (u: Unit, fallback: number) => { if (!early) { readerTurn(fallback); return; } void whole.then(() => { const i = units().findIndex((x) => x.doc === u.doc && x.el === u.el); if (i >= 0) readerTurn(i); }); };
    chapterNav.append(
      prev ? h('button', { type: 'button', class: 'cn-btn', onclick: () => go(prev, k - 1) }, icon('chevronLeft'), h('span', { dir: 'auto' }, h('small', null, t('prevChapter')), shownName(chapterTitle(prev)) || t('previousPage'))) : h('span'),
      next ? h('button', { type: 'button', class: 'cn-btn primary', onclick: () => go(next, k + 1) }, h('span', { dir: 'auto' }, h('small', null, t('nextChapter')), shownName(chapterTitle(next)) || t('nextPage')), icon('chevronRight')) : h('span', { class: 'end' }, t('endOfBook')),
    );
  }
  function showUnit(k: number, atEnd = false): void {
    const list = units();
    const u = list[Math.max(0, Math.min(list.length - 1, k))];
    if (!u) return;
    u.doc.chapter = u.index;
    for (const doc of docs) { doc.wrapper.hidden = docs.length > 1 && doc !== u.doc; doc.chapters.forEach((c, i) => { c.hidden = doc.chapters.length > 1 && i !== doc.chapter; }); doc.blocks = doc.chapters.length > 1 ? doc.allBlocks.filter((b) => doc.chapters[doc.chapter].contains(b)) : doc.allBlocks; }
    renderChapterNav();
    settleLines(atEnd ? u.el.lastElementChild ?? u.el : u.el, atEnd);
    placeScroll({ top: atEnd ? scroll.scrollHeight : 0 });
    lastTracked = null;
    hooks.update(); hooks.save();
    chapterListeners.forEach((fn) => fn());
  }
  /** A chapter turned by the reader (a swipe, the chapter buttons, a pull past the end): the reader's own — the open's
   *  later passes of restore do not take them back — and the new chapter is the place a resize holds (one under way
   *  included), so a re-settle never puts the chapter left back. (Its scroll may fire no event: a chapter's top to
   *  the next one's top.) */
  function readerTurn(k: number, atEnd = false): void {
    userScrolled = true;
    showUnit(k, atEnd);
    const c = currentLocator(); if (!c) return;
    placed = c.loc; placedAt = performance.now();
    holdHere();
  }
  /** Make sure the element's chapter is on screen (chapter mode) before scrolling to it. */
  function revealElement(el: Element): void {
    if (!chapterMode()) return;
    const list = units();
    const k = list.findIndex((u) => u.el === el || u.el.contains(el));
    if (k >= 0 && (list[k].doc.chapter !== list[k].index || list[k].doc.wrapper.hidden)) showUnit(k);
  }
  // Scroll-on mode: pulling past the end (or the start) of a chapter moves to the next (previous) one.
  {
    let pull = 0, pullDir = 0, armed = false, ty = 0, wheelT = 0;
    const atBottom = () => scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2;
    const atTop = () => scroll.scrollTop <= 1;
    const indicator = () => chapterNav.querySelector<HTMLElement>('.cn-pull');
    const paintPull = () => { const el = indicator(); if (el) el.style.setProperty('--pull', String(Math.min(1, pull / 110))); root.classList.toggle('pulling', pull > 8); };
    const fire = () => {
      const list = units(); const k = currentUnitIndex();
      if (pullDir > 0 && list[k + 1]) readerTurn(k + 1); else if (pullDir < 0 && list[k - 1]) readerTurn(k - 1, true);
      pull = 0; paintPull();
    };
    const reset = () => { pull = 0; pullDir = 0; armed = false; paintPull(); };
    scroll.addEventListener('touchstart', (e) => { if (!flowMode()) return; ty = e.touches[0].clientY; armed = atBottom() || atTop(); pull = 0; }, { passive: true });
    scroll.addEventListener('touchmove', (e) => {
      if (!flowMode() || !armed) return;
      const dy = e.touches[0].clientY - ty; ty = e.touches[0].clientY;
      if (dy < 0 && atBottom()) { pullDir = 1; pull += -dy; paintPull(); }
      else if (dy > 0 && atTop()) { pullDir = -1; pull += dy; paintPull(); }
      else if (pull > 0) { pull = Math.max(0, pull - Math.abs(dy)); paintPull(); }
    }, { passive: true });
    scroll.addEventListener('touchend', () => { if (!flowMode()) return; if (pull >= 110) fire(); else reset(); }, { passive: true });
    scroll.addEventListener('wheel', (e) => {
      if (!flowMode() || e.ctrlKey) return;
      if (e.deltaY > 0 && atBottom()) { pullDir = 1; pull += e.deltaY; }
      else if (e.deltaY < 0 && atTop()) { pullDir = -1; pull += -e.deltaY; }
      else { if (pull) reset(); return; }
      paintPull();
      window.clearTimeout(wheelT); wheelT = window.setTimeout(reset, 700);
      if (pull >= 240) { window.clearTimeout(wheelT); fire(); }
    }, { passive: true });
  }
  // Swipe between chapters on touch screens (chapter by chapter; "Turn pages by swiping" on). See SWIPE above.
  //  - The phone's own: a touch that begins in the system's Back zone (src/readkeys.ts inSystemZone) starts nothing here
  //    — no turn, so never a turn followed by the system's Back.
  //  - Direction decided once, when the finger has moved SLOP px: within LOCK_DEG of the horizontal it is a swipe,
  //    else a scroll (it then never turns, however it bends later).
  //  - It turns when it went `dist` px, or `flick` px quickly (`speed` px/ms over the last VEL_MS ms); else nothing.
  //  - Nothing when text is selected, a second finger came, a sheet or floating panel is open, or it began on
  //    something that still scrolls sideways that way (a wide table, code, a picture); a cancelled touch (Android's
  //    back gesture took it) turns nothing.
  //  - A book written right to left turns forward with a swipe to the right.
  // A turn made is told to src/readkeys.ts, so a Back the same swipe fired is not taken for leaving the book.
  {
    type Swipe = { x: number; y: number; at: number; el: Element | null; lock: '' | 'h' | 'v'; off: string; pts: [number, number][] };
    let sw: Swipe | null = null;
    /** Whether `el` (or an element it is in, within the page) can still scroll sideways the way a finger moving by
     *  `dx` would scroll it. */
    const scrollsSideways = (el: Element | null, dx: number): boolean => {
      for (let e = el; e && e !== scroll && e instanceof HTMLElement; e = e.parentElement) {
        if (e.scrollWidth <= e.clientWidth + 1) continue;
        const ox = getComputedStyle(e).overflowX; if (ox !== 'auto' && ox !== 'scroll') continue;
        const max = e.scrollWidth - e.clientWidth; const rtlEl = getComputedStyle(e).direction === 'rtl';
        const lo = rtlEl ? -max : 0, hi = rtlEl ? 0 : max;
        // (A finger moving left shows what lies to the right: scrollLeft grows.)
        if (dx < 0 ? e.scrollLeft < hi - 1 : e.scrollLeft > lo + 1) return true;
      }
      return false;
    };
    scroll.addEventListener('touchstart', (e) => {
      if (e.touches.length > 1) { if (sw) sw.off = 'fingers'; return; }
      const tch = e.touches[0]; const st = getSettings();
      const off = !chapterMode() ? 'mode' : !st.swipeTurn ? 'setting' : inSystemZone(tch.clientX, tch.clientY) ? 'system' : selecting() ? 'selection' : overBook() ? 'over' : '';
      sw = { x: tch.clientX, y: tch.clientY, at: performance.now(), el: e.target as Element, lock: '', off, pts: [[tch.clientX, performance.now()]] };
    }, { passive: true });
    scroll.addEventListener('touchmove', (e) => {
      if (!sw || sw.off) return;
      if (e.touches.length > 1) { sw.off = 'fingers'; return; }
      const tch = e.touches[0]; const dx = tch.clientX - sw.x, dy = tch.clientY - sw.y; const now = performance.now();
      sw.pts.push([tch.clientX, now]); while (sw.pts.length > 2 && now - sw.pts[0][1] > SWIPE.VEL_MS) sw.pts.shift();
      if (!sw.lock && Math.hypot(dx, dy) >= SWIPE.SLOP) {
        sw.lock = Math.abs(dy) <= Math.abs(dx) * Math.tan(SWIPE.LOCK_DEG * Math.PI / 180) ? 'h' : 'v';
        if (sw.lock === 'v') sw.off = 'vertical';
        else if (scrollsSideways(sw.el, dx)) sw.off = 'sideways-scroll';
      }
    }, { passive: true });
    scroll.addEventListener('touchcancel', () => { sw = null; }, { passive: true });
    scroll.addEventListener('touchend', (e) => {
      if (e.touches.length) return;   // (a finger of several lifted: the gesture is not over)
      const g = sw; sw = null;
      if (!g || g.off || !chapterMode() || selecting()) return;
      const tch = e.changedTouches[0]; const dx = tch.clientX - g.x, dy = tch.clientY - g.y; const now = performance.now();
      if (g.lock !== 'h' && Math.hypot(dx, dy) >= SWIPE.SLOP) g.lock = Math.abs(dy) <= Math.abs(dx) * Math.tan(SWIPE.LOCK_DEG * Math.PI / 180) ? 'h' : 'v';
      if (g.lock !== 'h' || Math.abs(dy) > Math.abs(dx) || scrollsSideways(g.el, dx)) return;
      const k0 = SWIPE[getSettings().swipeSensitivity] ?? SWIPE.normal;
      // (The speed of its last moments, the same way as the whole swipe; one that came back at the end turns nothing.)
      const ref = g.pts.find((q) => now - q[1] <= SWIPE.VEL_MS) ?? g.pts[0];
      const v = (tch.clientX - ref[0]) / Math.max(16, now - ref[1]);
      if (Math.sign(v) === -Math.sign(dx) && Math.abs(v) > SWIPE.BACK_V) return;
      const far = Math.abs(dx) >= k0.dist, quick = Math.abs(dx) >= k0.flick && Math.sign(v) === Math.sign(dx) && Math.abs(v) >= k0.speed;
      if (!far && !quick) return;
      const rtl = (docs.find((d) => !d.wrapper.hidden)?.render?.rtl ?? false);
      const forward = rtl ? dx > 0 : dx < 0;
      const k = currentUnitIndex();
      swipeTurned();
      readerTurn(forward ? k + 1 : k - 1, !forward);
    }, { passive: true });
  }

  /* ---------- position & progress ---------- */

  function docAt(y: number): OpenDoc | undefined {
    const sr = scroll.getBoundingClientRect();
    for (const d of docs) {
      const r = d.wrapper.getBoundingClientRect();
      if (r.bottom - sr.top > y) return d;
    }
    return docs[docs.length - 1];
  }

  /** The place being read. `exact`: also checked against the box of a run or chapter not laid out (one layout read
   *  more) — for a place held or saved; the reading bar, refreshed as the reader scrolls, does without. */
  function currentLocator(exact = false): { doc: OpenDoc; loc: Locator } | null {
    const probeY = 8;
    const sr = scroll.getBoundingClientRect();
    if (!reader.isConnected || sr.height < 40 || sr.width < 40) return null;
    const doc = docAt(probeY);
    if (!doc) return null;
    const blocks = doc.blocks;
    // Binary search for the first block whose bottom is below the probe line.
    let lo = 0, hi = blocks.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      const r = blocks[m].getBoundingClientRect();
      if (r.bottom - sr.top <= probeY) lo = m + 1; else hi = m;
    }
    // (A block in a chapter or a run not laid out — content-visibility — is measured as if it were, from the top of a box
    // only as tall as reckoned: one taller than that reaches past its box's bottom, over the text below it. When the box
    // of the block found ends above the probe, the block read is the first after that box — one read more, not two a
    // step of the search.)
    for (let guard = 0; exact && guard < 4 && blocks[lo]; guard++) {
      const box = blocks[lo].closest('.kr-run, .kr-chapter'); if (!box || box.getBoundingClientRect().bottom - sr.top > probeY) break;
      let j = lo + 1; while (j < blocks.length && box.contains(blocks[j])) j++;
      if (j >= blocks.length) break; lo = j;
    }
    const block = blocks[lo];
    const rect = block?.getBoundingClientRect();
    const offset = rect ? Math.min(1, Math.max(0, (sr.top + probeY - rect.top) / Math.max(1, rect.height))) : 0;
    const wr = doc.wrapper.getBoundingClientRect();
    let pct = Math.min(1, Math.max(0, (sr.top - wr.top + probeY) / Math.max(1, wr.height - sr.height * 0.5)));
    // Block index is always relative to the whole book, so a position survives switching
    // between chapter and continuous mode; progress is weighted by content, not by chapter count.
    const globalIdx = block ? blockIndexOf(doc, block) : -1;
    if (chapterMode() && doc.chapters.length > 1) {
      const cr = doc.chapters[doc.chapter].getBoundingClientRect();
      const within = Math.min(1, Math.max(0, (sr.top - cr.top + probeY) / Math.max(1, cr.height - sr.height * 0.5)));
      const first = doc.allBlocks.indexOf(blocks[0]);
      pct = doc.allBlocks.length ? Math.min(1, Math.max(0, (Math.max(0, first) + within * blocks.length) / doc.allBlocks.length)) : (doc.chapter + within) / doc.chapters.length;
    }
    const tocIdx = block ? tocIndexFor(doc, block) : -1;
    return { doc, loc: { bookId: doc.book.id, block: globalIdx >= 0 ? globalIdx : lo, offset, pct, chapter: doc.chapter, ...(tocIdx >= 0 ? { toc: tocIdx } : {}), ...(doc.book.format === 'txt' ? { split: 2 as const } : {}) } };
  }
  /** A plain text's place kept when its paragraphs were counted otherwise (db Locator.split): its block and the share
   *  through it found among the paragraphs it is in now. */
  function placeNow(doc: OpenDoc, loc: Locator): Locator {
    const old = doc.render?.oldBlocks;
    if (!old || loc.split || loc.block === undefined || doc.book.format !== 'txt') return loc;
    const k = Math.min(Math.max(0, loc.block), old.length - 2); if (k < 0) return loc;
    const n = old[k + 1] - old[k]; const at = Math.min(n - 1e-9, Math.max(0, (loc.offset ?? 0) * n));
    return { ...loc, block: old[k] + Math.floor(at), offset: at - Math.floor(at), split: 2 };
  }

  function scrollToLocator(loc: Locator): void {
    const doc = docs.find((d) => d.book.id === loc.bookId) ?? docs[0];
    if (!doc) return;
    loc = placeNow(doc, loc);
    for (const d of docs) if (d.render) sizeRuns(d.render.element);
    programmatic = performance.now();
    if (loc.anchor) { scrollToAnchor(loc.anchor); return; }
    // Positions are stored as whole-book block indices; older ones were chapter-local.
    let target = doc.allBlocks[loc.block ?? 0];
    if (chapterMode() && doc.chapters.length > 1) {
      const ch = Math.min(doc.chapters.length - 1, loc.chapter ?? 0);
      if (target && loc.chapter !== undefined && !doc.chapters[ch].contains(target)) {
        const local = doc.allBlocks.filter((b) => doc.chapters[ch].contains(b))[loc.block ?? 0];
        if (local) target = local;
      }
      const wantCh = target ? doc.chapters.findIndex((c) => c.contains(target)) : ch;
      const goCh = wantCh >= 0 ? wantCh : ch;
      if (goCh !== doc.chapter || doc.wrapper.hidden) { const k = units().findIndex((u) => u.doc === doc && u.index === goCh); if (k >= 0) showUnit(k); }
    }
    const sr = scroll.getBoundingClientRect();
    const block = target ?? doc.blocks[loc.block ?? 0];
    if (block) {
      settleAround(block);
      const r = block.getBoundingClientRect();
      placeScroll({ by: r.top - sr.top - 8 + (loc.offset ?? 0) * r.height });
    } else {
      const wr = doc.wrapper.getBoundingClientRect();
      placeScroll({ by: wr.top - sr.top + (loc.pct ?? 0) * wr.height });
    }
    placed = loc; placedAt = performance.now(); ownTop = heldTop = scroll.scrollTop;
    if (block && block === doc.allBlocks[loc.block ?? -1]) hold = { el: block, offset: loc.offset ?? 0, loc, at: placedAt }; else holdHere();
  }

  /** A long text's runs not laid out yet (formats/shared.ts textToParagraphs, groupLongChapter) take the height their text will
   *  have: the sizes measured on the first run — per character, and per paragraph (its last line, its spacing) — so
   *  that the book's length, the place's percentage and the scroll bar are right before the runs are laid out. Measured
   *  again whenever a place is gone to (the text's size, spacing or width may have changed). */
  function sizeRuns(el: HTMLElement): void {
    const run = [...el.querySelectorAll<HTMLElement>('.kr-run')].find((x) => x.offsetParent); const seen = run?.querySelectorAll(':scope > :not(:empty)'); const first = seen?.[0], last = seen?.[seen.length - 1];
    if (!run || !first || !last || !run.isConnected) return;
    const hgt = last.getBoundingClientRect().bottom - first.getBoundingClientRect().top; if (!(hgt > 0)) return;
    const cs = getComputedStyle(first); const lh = parseFloat(cs.lineHeight) || (parseFloat(cs.fontSize) || 16) * 1.6; const mb = parseFloat(cs.marginBlockEnd) || 0;
    const c = Number(run.style.getPropertyValue('--kr-run-c')) || 1, p = Number(run.style.getPropertyValue('--kr-run-p')) || 1;
    const ppx = lh * 0.5 + mb, cpx = Math.max(0, (hgt + mb - p * ppx) / c);
    const a = `${cpx.toFixed(4)}px`, b = `${ppx.toFixed(2)}px`;
    if (el.style.getPropertyValue('--kr-cpx') !== a) el.style.setProperty('--kr-cpx', a);
    if (el.style.getPropertyValue('--kr-ppx') !== b) el.style.setProperty('--kr-ppx', b);
  }

  function scrollToAnchor(anchor: string, flash = true): void {
    const el = document.getElementById(anchor);
    if (!el) return;
    revealElement(el);
    el.dispatchEvent(new CustomEvent('kr-reveal', { bubbles: true, detail: anchor }));
    settleAround(el);
    const sr = scroll.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    readerScroll({ by: r.top - sr.top - 12 });
    { const c = currentLocator(); if (c) { placed = c.loc; placedAt = performance.now(); } }
    holdHere();
    if (flash) { el.classList.add('kr-flash'); setTimeout(() => el.classList.remove('kr-flash'), 1600); }
    scheduleSave();
  }

  /** The book of those open whose place was saved last (places are stamped — db.stampAfter); for places saved before
   *  they were, the first book read and not finished (one scrolled past is marked finished), else the first. */
  function latestDoc(): OpenDoc | undefined {
    const has = (d: OpenDoc) => !!d.book.progress && d.book.progress.bookId === d.book.id;
    let best: OpenDoc | undefined;
    for (const d of docs) if (has(d) && (d.book.progressAt ?? 0) > (best?.book.progressAt ?? 0)) best = d;
    if (best) return best;
    return docs.find((d) => has(d) && (d.book.progress!.pct ?? 0) < 1 && !!(d.book.progress!.block || d.book.progress!.pct || d.book.progress!.anchor)) ?? docs[0];
  }

  function restore(): void {
    const first = docs[0];
    if (!first) return;
    if (asked) { asked(); return; }
    const jump = takeJump();
    if (jump) {
      const doc = docs.find((d) => d.book.id === jump.bookId) ?? first;
      if (jump.kind === 'bm') { const bm = doc.book.bookmarks.find((x) => x.id === jump.id); if (bm) { asked = () => scrollToLocator(bm.locator); asked(); return; } }
      if (jump.kind === 'toc') { const i = Number(jump.id); const item = doc.render?.toc?.[i]; if (item) { asked = () => scrollToAnchor(item.anchor, false); setTimeout(asked, 30); return; } }
      // (A place that is not in the book — a chapter it does not have — leaves the reading where it was.)
      if (jump.kind === 'anchor' && document.getElementById(jump.id)) { asked = () => scrollToAnchor(jump.id, false); setTimeout(asked, 30); return; }
      if (jump.kind === 'hl') { const hl = doc.book.highlights?.find((x) => x.id === jump.id); if (hl) { asked = () => toHighlight(doc, hl, false); setTimeout(asked, 50); return; } }
    }
    // (Books read together — a series, a merged session — open at the one read last, not at the first.)
    const at = latestDoc() ?? first;
    const p = at.book.progress;
    if (p && p.bookId === at.book.id) scrollToLocator(p); else settleLines(at.chapters[at.chapter]);
    // (Opened for its pictures — a novel's, from its page in the sources.)
    try { if (sessionStorage.getItem('kr.openGallery') === first.book.id) { sessionStorage.removeItem('kr.openGallery'); setTimeout(() => showGallery(), 400); } } catch { /* private mode */ }
  }

  /** Which contents entry a block falls under (the last one that starts at or before it). A binary search
   *  over the contents, so a book with thousands of entries costs a dozen comparisons a scroll, not thousands. */
  function tocAnchor(doc: OpenDoc, i: number): Element | null {
    let arr = anchorsOf.get(doc); if (!arr) { arr = []; anchorsOf.set(doc, arr); }
    // (A missing one is looked for again: its chapter may not be on the page yet.)
    const have = arr[i]; if (have?.isConnected) return have;
    const el = document.getElementById(doc.render?.toc?.[i]?.anchor ?? ''); if (el) arr[i] = el;
    return el;
  }
  function tocIndexFor(doc: OpenDoc, block: Element): number {
    const toc = doc.render?.toc ?? []; if (!toc.length) return -1;
    const startsBefore = (i: number): boolean | null => { const el = tocAnchor(doc, i); if (!el) return null; return !!(el.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) || el === block || el.contains(block); };
    let lo = 0, hi = toc.length - 1, best = -1;
    while (lo <= hi) {
      const m = (lo + hi) >> 1; let k = m; let r = startsBefore(k);
      while (r === null && k < hi) r = startsBefore(++k);
      if (r === null) { hi = m - 1; continue; }
      if (r) { best = k; lo = k + 1; } else hi = m - 1;
    }
    return best;
  }
  /** The first of `blocks` (in the book's order) at `el`, in it or after it, or -1. A binary search: one by one, the
   *  contents of a book of hundreds of chapters took seconds to open on a phone. */
  function firstBlockFrom(blocks: HTMLElement[], el: Element): number {
    let lo = 0, hi = blocks.length;
    while (lo < hi) { const m = (lo + hi) >> 1; const b = blocks[m]; if (b === el || (el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) hi = m; else lo = m + 1; }
    return lo < blocks.length ? lo : -1;
  }
  function labelFor(doc: OpenDoc, blockIdx: number): string {
    const block = doc.allBlocks[blockIdx]; if (!block) return doc.book.title;
    const i = tocIndexFor(doc, block);
    return (i >= 0 ? doc.render?.toc?.[i]?.label : '') || doc.book.title;
  }
  /** A block's place in the whole book (looked up, not searched for: a hit list has hundreds). */
  function blockIndexOf(doc: OpenDoc, block: Element): number {
    let m = blockIdx.get(doc);
    // (Known by the list itself, which is made anew when chapters come: a book opened at its last chapter gets the others
    // before it, and its last block stays the last.)
    if (m?.of !== doc.allBlocks) { const at = new WeakMap<Element, number>(); doc.allBlocks.forEach((b, i) => at.set(b, i)); m = { of: doc.allBlocks, at }; blockIdx.set(doc, m); }
    return m.at.get(block) ?? -1;
  }

  /* ---------- the next volume, when the book ends ---------- */
  let nextVol: Book | null = null; let queued = false; const nextPill = nextVolumePill(root); onDispose(nextPill.hide);
  const findNext = () => nextQueued(books[books.length - 1].id).then(async (q) => { if (q) { nextVol = q; queued = true; return; } queued = false; nextVol = nextVolume(books[books.length - 1], await db.allBooks()); }).catch(() => undefined);
  void findNext().then(() => updateChrome());
  const offerNext = (pct: number) => {
    // (Taken away a little further back than it came, so it does not blink at the edge.)
    if (!nextVol || pct < 0.97) { nextPill.hide(); return; }
    if (pct < 0.985) return;
    const next = nextVol;
    nextPill.show(`${queued ? t('nextInOrder') : t('nextVolume')}: ${next.title}`, () => goNextVolume(books[books.length - 1].id, next.id));
  };
  // Reading in order: scrolling on past the end goes to the next book.
  const lastUnitShown = () => { const d = docs[docs.length - 1]; return !chapterMode() || d.chapters.length <= 1 || (d.chapter >= d.chapters.length - 1 && !d.wrapper.hidden); };
  onDispose(overscrollNext(scroll, () => (queued && nextVol && lastUnitShown() ? nextVol.id : null), (id) => goNextVolume(books[books.length - 1].id, id)));


  // (All reads first, then all writes: a write between two reads would make the browser lay the page out
  // again in the middle of a scroll.)
  const unitWords = new WeakMap<Element, { start: number; after: number[] }>();
  const wordsLeft = (doc: OpenDoc, unit: Element, block: number): number => {
    let u = unitWords.get(unit);
    if (!u) {
      // The unit's blocks are one run of allBlocks; the words after each one, summed once.
      let start = -1, endAt = doc.allBlocks.length;
      for (let i = 0; i < doc.allBlocks.length; i++) { const inside = unit.contains(doc.allBlocks[i]); if (inside && start < 0) start = i; else if (!inside && start >= 0) { endAt = i; break; } }
      if (start < 0) { start = 0; endAt = 0; }
      const after = new Array<number>(endAt - start + 1).fill(0);
      for (let i = endAt - 1; i >= start; i--) after[i - start] = after[i - start + 1] + wordCount(doc.allBlocks[i]);
      u = { start, after }; unitWords.set(unit, u);
    }
    const i = Math.min(u.after.length - 1, Math.max(0, block - u.start));
    return u.after[i];
  };
  /* ---------- the reading bar's numbers ---------- */
  // A page of a flowing book is one screen of its text as it is read — the frame the text has with the chrome hidden
  // (.read-frame), at the font, size and margins in force. The sizes the count needs (the chapter's place and height,
  // the frame's) are measured once and kept until something is resized — the text (pictures loading, a run of a long
  // text laid out, the font changed), the screen (turned), the frame — so a scroll costs only arithmetic on scrollTop.
  interface Geo { unit: Element; uTop: number; uH: number; sTop: number; fTop: number; pageH: number; max: number }
  let geo: Geo | null = null; let geoDirty = true;
  const measure = (unit: Element): Geo => {
    if (geo && !geoDirty && geo.unit === unit) return geo;
    const sr = scroll.getBoundingClientRect(), ur = unit.getBoundingClientRect(), fr = frame.getBoundingClientRect();
    geoDirty = false;
    return (geo = { unit, uTop: ur.top - sr.top + scroll.scrollTop, uH: ur.height, sTop: sr.top, fTop: fr.top, pageH: Math.max(40, fr.height), max: scroll.scrollHeight - scroll.clientHeight });
  };
  /** The page being read in a chapter (the one at the top of the frame; the last once the chapter's end is in the
   *  frame, or the text can go no further), the chapter's pages, and how far into the chapter, 0–100. */
  const pagesIn = (unit: Element): { page: number; pages: number; pct: number; screens: number } => {
    const g = measure(unit); const st = scroll.scrollTop;
    const top = g.sTop + g.uTop - st; const pos = g.fTop - top;
    const pages = Math.max(1, Math.ceil(g.uH / g.pageH - 0.01));
    const end = top + g.uH <= g.fTop + g.pageH + 1 || st >= g.max - 1;
    const page = end ? pages : Math.min(pages, Math.max(1, Math.floor(pos / g.pageH + 0.01) + 1));
    const pct = end ? 100 : Math.round(Math.min(1, Math.max(0, pos / Math.max(1, g.uH - g.pageH))) * 100);
    return { page, pages, pct, screens: g.uH / g.pageH };
  };
  /** The chapter being read: the one shown (chapter by chapter), or the one the place is in (continuous reading). */
  const chapterSets = new WeakMap<HTMLElement[], Set<Element>>();
  const unitOf = (doc: OpenDoc, block: Element | undefined): HTMLElement => {
    if (doc.chapters.length <= 1) return doc.chapters[0] ?? doc.wrapper;
    if (chapterMode()) return doc.chapters[doc.chapter] ?? doc.chapters[0];
    let set = chapterSets.get(doc.chapters); if (!set) { set = new Set(doc.chapters); chapterSets.set(doc.chapters, set); }
    for (let e: Element | null = block ?? null; e; e = e.parentElement) if (set.has(e)) return e as HTMLElement;
    return doc.chapters[0];
  };
  // The book's length beyond the chapter: each chapter's characters and words, counted once in idle moments, and only
  // when an item that needs them is on the bar. Pages in the book are reckoned from them: the chapters not on the page
  // are not laid out (one chapter at a time, or kept unlaid until near), so their pages are the characters left over
  // the characters a page of this chapter holds — shown with «≈».
  interface Counts { chapters: HTMLElement[]; chars: number[]; words: number[] }
  const counts = new WeakMap<OpenDoc, Counts>(); const counting = new WeakSet<OpenDoc>();
  const countBook = (doc: OpenDoc): Counts | null => {
    const c = counts.get(doc); if (c && c.chapters === doc.chapters) return c;
    if (counting.has(doc)) return null;
    counting.add(doc);
    const chapters = doc.chapters; const chars: number[] = [], words: number[] = [];
    const step = (deadline?: { timeRemaining(): number }) => {
      if (!reader.isConnected || doc.chapters !== chapters) { counting.delete(doc); return; }
      const until = performance.now() + (deadline ? Math.max(2, Math.min(12, deadline.timeRemaining() - 1)) : 6);
      while (chars.length < chapters.length && performance.now() < until) {
        const k = chars.length; const u: Unit = { doc, el: chapters[k], index: k };
        chars.push(chapters[k].textContent?.length ?? 0);
        words.push(chapters.length === 1 ? doc.allBlocks.reduce((a, b) => a + wordCount(b), 0) : blocksOfUnit(u).reduce((a, b) => a + wordCount(b), 0));
      }
      if (chars.length < chapters.length) { const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(step, { timeout: 1500 }); else window.setTimeout(step, 30); return; }
      counts.set(doc, { chapters, chars, words }); counting.delete(doc); updateChrome();
    };
    const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(step, { timeout: 1500 }); else window.setTimeout(step, 30);
    return null;
  };
  const density = new WeakMap<OpenDoc, number>();
  const BOOK_ITEMS = ['bookPage', 'bookLeft', 'timeBook'] as const;
  let lastLabel = '', lastTitleDoc: OpenDoc | null = null;
  const updateChrome = throttle(() => {
    const cur = currentLocator();
    if (!cur) return;
    const named = labelFor(cur.doc, cur.loc.block ?? 0);
    const label = named === cur.doc.book.title ? named : shownName(named);
    const pct = Math.round(cur.loc.pct * 100);
    const block = cur.loc.block ?? 0;
    const unitEl = unitOf(cur.doc, cur.doc.allBlocks[block]);
    const v: import('../ui/readbar').BarValues = { chapter: label, title: cur.doc.book.title, bookPct: pct };
    if (statusBar.hidden === false) {
      const p = pagesIn(unitEl); v.page = p.page; v.pages = p.pages; v.chapterPct = p.pct;
      // The book's pages: this chapter's own, and the others' reckoned (a book of one chapter: counted, exact).
      const k = cur.doc.chapters.indexOf(unitEl);
      const c = BOOK_ITEMS.some((id) => bar.wants(id)) && cur.doc.chapters.length > 1 ? countBook(cur.doc) : null;
      if (cur.doc.chapters.length <= 1 || k < 0) { v.bookPage = p.page; v.bookPages = p.pages; }
      else if (c && (bar.wants('bookPage') || bar.wants('bookLeft'))) {
        if (c.chars[k] >= 400 && p.screens > 0.2) density.set(cur.doc, c.chars[k] / p.screens);
        const per = density.get(cur.doc);
        if (per) {
          let before = 0, after = 0; for (let i = 0; i < c.chars.length; i++) if (i < k) before += c.chars[i]; else if (i > k) after += c.chars[i];
          const pb = Math.round(before / per), pa = Math.round(after / per);
          v.bookPage = pb + p.page; v.bookPages = pb + p.pages + pa; v.bookApprox = true;
        }
      }
      // Minutes left at the reader's own pace (once the book's statistics know it: src/stats.ts).
      const speed = bar.wants('timeChapter') || bar.wants('timeBook') ? trackers.get(cur.doc)?.speed() : null;
      if (speed) {
        const inChapter = wordsLeft(cur.doc, unitEl, block);
        if (bar.wants('timeChapter')) v.minsChapter = Math.ceil(inChapter / speed);
        if (bar.wants('timeBook')) {
          if (cur.doc.chapters.length <= 1 || k < 0) v.minsBook = Math.ceil(inChapter / speed);
          else if (c) { let after = 0; for (let i = k + 1; i < c.words.length; i++) after += c.words[i]; v.minsBook = Math.ceil((inChapter + after) / speed); }
        }
      }
    }
    // — writes —
    if (label !== lastLabel || cur.doc !== lastTitleDoc) {
      lastLabel = label; lastTitleDoc = cur.doc;
      clear(title);
      title.append(document.createTextNode(cur.doc.book.title), h('small', { dir: 'auto' }, label !== cur.doc.book.title ? label : (cur.doc.book.author ?? '')));
      title.setAttribute('dir', 'auto');
      footerWhere.textContent = docs.length > 1 ? `${docs.indexOf(cur.doc) + 1}/${docs.length} · ${label}` : label;
      footerWhere.setAttribute('dir', 'auto');
    }
    const pctText = formatPercent(pct, 'prose');
    if (footerPct.textContent !== pctText) { footerPct.textContent = pctText; footerBar.style.width = `${pct}%`; }
    bar.set(v);
    offerNext(cur.doc !== docs[docs.length - 1] || !lastUnitShown() ? 0 : scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2 ? 1 : cur.loc.pct);
  }, 150);
  // (The sizes kept for the count are measured again when the text, the frame or the scroller change size.)
  { const geoObs = new ResizeObserver(() => { geoDirty = true; updateChrome(); }); geoObs.observe(flow); geoObs.observe(frame); onDispose(() => geoObs.disconnect()); }

  function scheduleSave(): void {
    window.clearTimeout(saveTimer); savePending = true;
    saveTimer = window.setTimeout(saveProgress, 600);
  }
  async function saveProgress(): Promise<void> {
    savePending = false;
    // (Until the reader scrolls again, the place saved is the one held — never where a layout change or the engine left
    // the text for a moment.)
    const held = heldLoc(); const heldDoc = held ? docs.find((d) => d.book.id === held.bookId) : undefined;
    const cur = held && heldDoc ? { doc: heldDoc, loc: held } : currentLocator(true);
    if (!cur) return;
    await db.updateBook(cur.doc.book.id, (b) => { b.progress = cur.loc; b.progressAt = stampAfter(b.progressAt); });
    if (cur.doc.book.track && cur.loc.toc !== undefined) void import('../ui/track').then((m) => m.pushProgress(cur.doc.book, cur.loc.toc! + 1));
    scheduleSync();
    cur.doc.book.progress = cur.loc;
    // Books fully scrolled past count as finished.
    for (const d of docs) if (d !== cur.doc && docs.indexOf(d) < docs.indexOf(cur.doc) && (d.book.progress?.pct ?? 0) < 1) { d.book.progress = { bookId: d.book.id, pct: 1 }; await db.updateBook(d.book.id, (b) => { b.progress = d.book.progress; }); }
  }

  hooks.update = () => updateChrome();
  hooks.save = () => scheduleSave();
  if (saveSoon) scheduleSave();
  const trackThrottled = throttle(trackProgress, 400);
  scroll.addEventListener('scroll', () => {
    // (The reader's scroll — an input of theirs within the second, or a scroll of theirs still going on (a fling goes on
    // after the finger has left) —, not the reader's own placing (`programmatic`), nor the text reflowing while the
    // window changes size, nor the engine's own scroll while the place is held (see «held through layout changes»
    // below): those are neither taken for the reader's nor saved, and the engine's is put back.)
    const now = performance.now();
    // (Told late — a slow or busy device draws its next frame long after the placing —: still the reader's own, the text
    // standing where it was put and no input since. Taken for the reader's, it let go of the place held, and the text
    // stayed where the runs laid out after it had moved it: a book opened a line or a paragraph off.)
    const own = Math.abs(scroll.scrollTop - ownTop) <= 2 && (now - programmatic <= 150 || (!pointerHeld && lastInputAt < programmatic && lastUserScrollAt < programmatic));
    const input = recentInput(now);
    // (Nor the layout's own: with no input, an offset gone far while the text held stays within a line or two — the runs
    // above it laid out, the browser keeping it in view —. A scroll of a script's or a screen reader's moves the text
    // as far as the offset.)
    const laid = (): boolean => { if (!holdValid() || early) return false; const d = holdDrift(); return d !== null && Math.abs(d) <= 48 && Math.abs(scroll.scrollTop - heldTop) > Math.abs(d) + 2; };
    const engine = !own && !input && !burst && (holdingNow(now) || laid());
    const byReader = !own && (!burst || input) && !engine;
    seenTop = scroll.scrollTop;
    if (byReader && !input && !(suspect && now - suspect.at < 500)) suspect = { at: now, hold, lastUser: lastUserScrollAt, userScrolled };
    if (byReader) { userScrolled = true; lastUserScrollAt = now; }
    if (engine) putHold('the engine scrolled');
    updateChrome(); if (byReader || (own && !burst)) scheduleSave(); trackThrottled(); noteStable(); focusThrottled();
  }, { passive: true });
  // Focus mode: the paragraph under the reading line (a little above the middle of the screen) is the one
  // that stands out; the rest of the page is dimmed by CSS. Found by a point test, so it costs nothing.
  let focused: HTMLElement | null = null;
  const syncFocus = () => {
    if (!getSettings().focusMode) { focused?.classList.remove('kr-focus'); focused = null; return; }
    const r = scroll.getBoundingClientRect();
    const y = r.top + r.height * 0.4;
    let hit: HTMLElement | null = null;
    for (const x of [0.5, 0.3, 0.7]) { const el = document.elementFromPoint(r.left + r.width * x, y) as HTMLElement | null; hit = el?.closest<HTMLElement>(BLOCK_SELECTOR) ?? null; if (hit && flow.contains(hit)) break; hit = null; }
    if (hit === focused) return;
    focused?.classList.remove('kr-focus'); focused = hit; focused?.classList.add('kr-focus');
  };
  const focusThrottled = throttle(syncFocus, 80);
  window.setTimeout(syncFocus, 600);
  // Re-settled after a resize. The screen turned, the window resized, full screen entered or left, the zoom changed:
  // the text reflows — over many frames when a Mac's window animates into full screen as the book opens
  // (setImmersive) —, and the scroll events that reflow causes are not the reader's. So from the first change the
  // place held is kept (the place the text was put at, or where the reader's scroll settled; if they scrolled since,
  // where they are now), those scroll events are neither taken for the reader's nor saved, the place is put back at
  // each change of width, and once the size has stayed still for a moment it is put back again — the same paragraph,
  // at the same offset — unless the reader has scrolled since (a wheel, a touch, a press on the text or a reading key,
  // then a scroll). Only when the width changed: a change of height alone — the chrome, the system's bars, a phone's
  // keyboard — does not reflow the text, which is left where it is on the screen.
  let stableTimer = 0; let lastW = scroll.clientWidth; let settledW = lastW; let resizing = false;
  let lastScrollAt = 0;
  {
    const onInput = () => { lastInputAt = performance.now(); suspect = null; };
    const READ_KEYS = new Set(['PageUp', 'PageDown', 'ArrowUp', 'ArrowDown', 'Home', 'End', ' ', 'Spacebar', 'j', 'k']);
    const onKey = (e: KeyboardEvent) => { if (READ_KEYS.has(e.key)) onInput(); };
    // (A finger or the mouse held down on the text — dragging the scroll bar, a finger moving slowly —: its scroll is the
    // reader's however long it lasts.)
    const onDown = () => { onInput(); pointerHeld = true; };
    const onUp = () => { if (pointerHeld) { pointerHeld = false; onInput(); } };
    const evs = ['wheel', 'touchstart'] as const;
    for (const ev of evs) scroll.addEventListener(ev, onInput, { passive: true, capture: true });
    scroll.addEventListener('pointerdown', onDown, { passive: true, capture: true });
    const ups = ['pointerup', 'pointercancel', 'touchend', 'touchcancel'] as const;
    for (const ev of ups) window.addEventListener(ev, onUp, { passive: true, capture: true });
    document.addEventListener('keydown', onKey, { capture: true });
    onDispose(() => { for (const ev of evs) scroll.removeEventListener(ev, onInput, { capture: true }); scroll.removeEventListener('pointerdown', onDown, { capture: true }); for (const ev of ups) window.removeEventListener(ev, onUp, { capture: true }); document.removeEventListener('keydown', onKey, { capture: true }); });
  }
  const resettle = () => {
    const b = burst; burst = null;
    if (!b || !reader.isConnected) { resizing = false; return; }
    settledW = scroll.clientWidth; layoutAt = performance.now();
    // (A book still being made a chapter first puts its own place back as it grows: early's settle, above.)
    if (b.reflowed && lastUserScrollAt <= b.since && !early) {
      putHold('resized');
      // (Once more a frame later: a chapter laid out by the first put-back can move the text a little.)
      requestAnimationFrame(() => {
        if (reader.isConnected && !burst && lastUserScrollAt <= b.since) putHold('resized (a frame later)');
        // (The engine's own scroll that still comes just after — a Mac's window ending its full-screen animation moves
        // the offset once more — is put back: SETTLE_GRACE from now.)
        if (!burst) { resizing = false; layoutAt = performance.now(); }
      });
    } else { resizing = false; noteStable(); }
  };
  const sizeChanging = () => {
    if (!reader.isConnected) return;
    layoutAt = performance.now();
    if (!burst) {
      window.clearTimeout(stableTimer);
      // (A scroll with no input just before — the engine's, told before the resize —: what was held before it.)
      const sp = suspect; suspect = null;
      if (sp && performance.now() - sp.at < 500 && lastInputAt < sp.at) { hold = sp.hold; lastUserScrollAt = sp.lastUser; userScrolled = sp.userScrolled; logPlace('a scroll with no input just before the resize: the engine\'s'); }
      // (The reader scrolled after the place was last held — within the moment noteStable waits —: where they are now.)
      if (!hold || lastUserScrollAt > hold.at) holdHere();
      burst = { since: performance.now(), reflowed: false };
      resizing = true;
      logPlace('resize begins', { held: hold?.loc?.block ?? null });
    }
    if (Math.abs(scroll.clientWidth - settledW) >= 2) burst.reflowed = true;
    if (burst.reflowed && lastUserScrollAt <= burst.since && !early) { const b = burst; requestAnimationFrame(() => { if (burst === b && reader.isConnected && lastUserScrollAt <= b.since) putHold('resizing'); }); }
    window.clearTimeout(burstTimer); burstTimer = window.setTimeout(resettle, 350);
  };
  {
    // (Only a change of width starts one: a phone's address bar or keyboard changes the height alone, while the reader
    // flings — those are left to the reader. Full screen and the zoom change the width.)
    const vv = window.visualViewport; let winW = window.innerWidth, vvW = vv?.width ?? 0;
    // (A change of height alone still moves the engine's offset — a Mac's window growing into full screen —: a scroll
    // with no input just after it is the engine's, SETTLE_GRACE.)
    const onWin = () => { layoutAt = performance.now(); if (burst || Math.abs(window.innerWidth - winW) >= 1) { winW = window.innerWidth; sizeChanging(); } };
    const onVv = () => { layoutAt = performance.now(); if (vv && (burst || Math.abs(vv.width - vvW) >= 1)) { vvW = vv.width; sizeChanging(); } };
    window.addEventListener('resize', onWin); document.addEventListener('fullscreenchange', sizeChanging); vv?.addEventListener('resize', onVv);
    onDispose(() => { window.removeEventListener('resize', onWin); document.removeEventListener('fullscreenchange', sizeChanging); vv?.removeEventListener('resize', onVv); window.clearTimeout(burstTimer); });
  }
  // Held through layout changes. On an engine with no scroll anchoring (WebKit: a Mac's and an iPhone's web view,
  // Linux's WebKitGTK) a change of height above the place moves the text under the reader: a long text's run of
  // paragraphs laid out as it comes near (its height reckoned until then), a chapter made later than the book was shown,
  // a font come (the lines a little taller or shorter), a picture decoded, the zoom or the window changed. Chromium
  // anchors the scroll itself, mostly. So whatever the reader did not cause — the content's size changed (the text, each
  // run and chapter: a ResizeObserver), a font loaded, a picture loaded — puts the text back at the place held, until the
  // reader scrolls again; and a scroll with no input from the reader within SETTLE_GRACE of the window or the zoom
  // changing size is the engine's (the scroll handler above). Never against the reader: not
  // while they scroll (the place is held anew where their scroll settles), not while the window is still changing size
  // (resettle does it then), not in a book still being made a chapter first (early's own settle).
  const keepPlace = (why: string) => {
    if (!reader.isConnected || burst || early || !holdValid()) return;
    // (The offset moved since the scroll handler last saw it: a scroll of the reader's not yet told — left to that
    // handler —, or the layout change's own (Chromium's scroll anchoring, a clamp at the end): the place put back
    // regardless, and the scroll event to come is the reader's own placing.)
    // (Never within the reader's own input — a scroll of theirs may be under way, a smooth one not started yet.)
    const moved = Math.abs(scroll.scrollTop - seenTop) > 1;
    if (recentInput(performance.now())) return;
    putHold(why);
    if (moved) { programmatic = performance.now(); ownTop = scroll.scrollTop; }
  };
  {
    const parts = new ResizeObserver(() => keepPlace('the layout changed'));
    const watched = new WeakSet<Element>();
    const watch = () => { for (const d of docs) { const el = d.render?.element; if (!el) continue; for (const x of [el, ...el.children]) if (!watched.has(x)) { watched.add(x); parts.observe(x); } } };
    watch(); parts.observe(flow);
    for (const d of docs) d.render?.element.addEventListener('kr-content-changed', watch);
    root.addEventListener('kr-rerender', () => requestAnimationFrame(watch));
    // (A font come or a picture decoded: their sizes as the rest. A long text's runs not laid out yet take the height
    // measured in the fonts now loaded.)
    const fontsDone = () => { for (const d of docs) if (d.render) sizeRuns(d.render.element); keepPlace('a font loaded'); };
    document.fonts?.addEventListener?.('loadingdone', fontsDone);
    const imgDone = (e: Event) => { if ((e.target as Element)?.tagName === 'IMG') keepPlace('a picture loaded'); };
    flow.addEventListener('load', imgDone, true);
    onDispose(() => { parts.disconnect(); document.fonts?.removeEventListener?.('loadingdone', fontsDone); flow.removeEventListener('load', imgDone, true); });
  }
  // (A scroll of the reader's settled: their place is the one held from now on.)
  const noteStable = () => { lastScrollAt = performance.now(); if (resizing) return; window.clearTimeout(stableTimer); stableTimer = window.setTimeout(() => { if (resizing) return; if (!hold || lastUserScrollAt > hold.at) holdHere(); layAhead(); }, 250); };
  // Continuous reading keeps chapters away from the screen unlaid (content-visibility), and laying one out when
  // it comes near takes a frame or three on a phone — a page of Arabic, shaped, is slow work — which showed as
  // a catch in every fling that reached a new chapter. So once the scrolling has settled, the chapters within
  // two screens below are laid out in idle moments, one at a time, and are ready when the reader gets there.
  let aheadTimer = 0;
  const layAhead = () => {
    window.clearTimeout(aheadTimer);
    if (!reader.isConnected || chapterMode()) return;
    const step = () => {
      // (Not into a fling that has started since: the next settling brings it back.)
      if (!reader.isConnected || chapterMode() || performance.now() - lastScrollAt < 200) return;
      const sr = scroll.getBoundingClientRect(); const until = sr.bottom + sr.height * 2;
      for (const doc of docs) for (const ch of doc.chapters) {
        const r = ch.getBoundingClientRect();
        if (r.bottom < sr.top - sr.height) continue;
        if (r.top > until) return;
        const last = ch.lastElementChild; if (!last) continue;
        const t0 = performance.now(); last.getBoundingClientRect();
        // One slow chapter per idle slot; the rest follow in the next.
        if (performance.now() - t0 > 3) { const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(() => step(), { timeout: 1500 }); else aheadTimer = window.setTimeout(step, 50); return; }
      }
    };
    const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(() => step(), { timeout: 1500 }); else aheadTimer = window.setTimeout(step, 50);
  };
  onDispose(() => window.clearTimeout(aheadTimer));
  window.setTimeout(layAhead, 900);
  const sizeObs = new ResizeObserver(() => {
    geoDirty = true; updateChrome();
    // (The scroller's height alone — the chrome or the reading bar shown or hidden — opens no window for the engine's
    // scroll: only the window's own resize does, below.)
    const w = scroll.clientWidth;
    // (Only the height changed — the chrome or the reading bar shown or hidden, the system's bars: the text does not
    // flow again, and is left where it is on the screen; put back at the scroller's new top, it jumped.)
    if (Math.abs(w - lastW) < 2) return;
    lastW = w;
    sizeChanging();
  });
  sizeObs.observe(scroll); onDispose(() => sizeObs.disconnect());
  window.setTimeout(noteStable, 1500);
  updateChrome();
  onDispose(() => { window.clearTimeout(saveTimer); void saveProgress(); docs.forEach((d) => d.render?.dispose()); });

  /* ---------- the book's own fonts (src/fontfind) ---------- */
  onDispose(setOpenBook({ kind: 'text', books: docs.map((d) => d.book), root: reader, file: (b) => db.getFile(b.id).then((f) => f ?? null) }));
  const seeFonts = () => { if (!gone() && getSettings().publisherStyles && docs.some((d) => d.book.format === 'epub')) void import('../fontfind/missing').then((m) => m.atOpening()).catch(() => undefined); };
  window.setTimeout(seeFonts, 1200);

  /* ---------- settings ---------- */
  let ownCss = getSettings().customCss;
  let typoOn = getSettings().bookFormat || getSettings().smartTypography;
  onDispose(onSettingsChange((s) => {
    // (Where the reading is, read before the change is laid out.)
    // (The place held, while the reader has not scrolled since: not where a layout change may have left the text.)
    const held = heldLoc(); const heldDoc = held ? docs.find((d) => d.book.id === held.bookId) : undefined;
    const before = reader.isConnected ? (held && heldDoc ? { doc: heldDoc, loc: held } : currentLocator(true)) : null;
    applySettings(reader, s); applyTitleSettings(reader, s); syncChrome(); syncComfort(); geoDirty = true; updateChrome();
    const want = s.bookFormat || s.smartTypography;
    // (The highlights taken off and put on again: on the text as it is now — a mark cut a changed word in pieces, and
    // turned back the text came out doubled.)
    if (want !== typoOn) { typoOn = want; for (const d of docs) if (d.render) { unmarkHighlights(d); (want ? applyTypography : revertTypography)(d.render.element); applyHighlights(d); } }
    syncFocus();
    // (The reader's own CSS may ask of the paragraphs what runs would change: a long chapter stands whole till it is opened again.)
    if (s.customCss !== ownCss) { ownCss = s.customCss; for (const d of docs) if (d.render) ungroupChapter(d.render.element); }
    { const k = JSON.stringify([s.align, s.justifyGap, s.fontSize, s.fontWeight, s.latinFont, s.arabicFont, s.cjkFont, s.wordSpacing, s.letterSpacing, s.textWidth, s.margin, s.hyphenate, s.indent, s.bookFormat, s.publisherStyles, s.customCss, s.bookSizes]); if (k !== justifyKey) { justifyKey = k; justify(true); } }
    // Text size, line spacing, margins, a font: the text flows again, and the paragraph being read is kept at the top.
    for (const d of docs) if (d.render) sizeRuns(d.render.element);
    if (before) { const after = currentLocator(); if (after && (after.doc !== before.doc || after.loc.block !== before.loc.block || Math.abs((after.loc.offset ?? 0) - (before.loc.offset ?? 0)) > 0.02)) scrollToLocator(before.loc); }
  }));
  root.addEventListener('kr-rerender', async () => {
    const cur = currentLocator();
    for (const doc of docs) await renderDoc(doc);
    allImages = docs.flatMap((d) => d.render?.images ?? []);
    applyLayoutMode();
    if (cur) scrollToLocator(cur.loc);
    seeFonts();
  });
  applyLayoutMode();

  /* ---------- speed reading ---------- */
  async function startSpeedReading(): Promise<void> {
    const cur = currentLocator(); if (!cur) return;
    const { speedReader, rsvpUnits } = await import('../ui/rsvp');
    const from = cur.loc.block ?? 0; const unit = cur.doc.chapters[cur.doc.chapter] ?? cur.doc.wrapper;
    // The words from here to the end of the chapter (or of the book in continuous mode), with where each block starts.
    const starts: number[] = []; let text = '';
    for (let i = from; i < cur.doc.allBlocks.length; i++) { const b = cur.doc.allBlocks[i]; if (chapterMode() && !unit.contains(b)) break; if (b.tagName === 'IMG') continue; starts.push(rsvpUnits(text).length); text += (b.textContent ?? '') + ' '; }
    const units = rsvpUnits(text); if (!units.length) { toast(t('noResults')); return; }
    root.classList.add('immersive');
    speedReader(root, units, { onClose: (at) => {
      // Back in the text where the reading stopped.
      let k = 0; for (let j = 0; j < starts.length; j++) if (starts[j] <= at) k = j;
      scrollToLocator({ bookId: cur.doc.book.id, block: from + k, offset: 0, pct: cur.loc.pct, ...(cur.loc.split ? { split: cur.loc.split } : {}) });
    } });
  }

  /* ---------- a way back after a jump ---------- */
  // Following a link, a contents entry, a bookmark or a search hit leaves the place being read; a pill offers
  // the way back to it (and back again, and so on), as long as the reader has not moved on by themselves.
  const back = jumpBack(root, (loc) => { scrollToLocator(loc as Locator); }, () => currentLocator()?.loc ?? null, scroll);
  onDispose(back.dispose);

  /* ---------- links & taps ---------- */
  /** A link that would load a page of the app itself (its address the app's, not another site's). */
  const staysInApp = (a: HTMLAnchorElement): boolean => { try { return new URL(a.href, location.href).origin === location.origin; } catch { return true; } };
  /** The id of the place in the book a `#…` link points to (by id, or by an old `name` anchor), or null. */
  let linkIds = 0;
  const placeOfLink = (a: HTMLAnchorElement): string | null => {
    const raw = (a.getAttribute('href') ?? '').split('#')[1]; if (!raw) return null;
    let frag = raw; try { frag = decodeURIComponent(raw); } catch { /* as written */ }
    const target = flow.querySelector<HTMLElement>(`[id="${CSS.escape(frag)}"]`) ?? flow.querySelector<HTMLElement>(`a[name="${CSS.escape(frag)}"]`);
    if (!target || target === a) return null;
    if (!target.id) target.id = `kr-link-${++linkIds}`;
    return target.id;
  };
  flow.addEventListener('dblclick', (e) => {
    if (!document.documentElement.classList.contains('pc')) return;
    const img = (e.target as HTMLElement).closest('img') as HTMLImageElement | null; if (!img || !allImages.length || !getSettings().pictureZoom) return;
    const idx = allImages.findIndex((im) => im.anchor === img.id); if (idx >= 0) { e.preventDefault(); document.getSelection()?.removeAllRanges(); showGallery(idx); }
  });
  flow.addEventListener('click', (e) => {
    // A picture first — even one inside a link (books often link their pictures), unless it is a small one in a
    // line of text (a footnote's mark): tapped, it opens on its own, to look closer, save, copy or share.
    const img = (e.target as HTMLElement).closest('img') as HTMLImageElement | null;
    const linkOf = (e.target as HTMLElement).closest('a[data-kr-anchor]') as HTMLElement | null;
    const small = !!img && (img.classList.contains('inline') || img.getBoundingClientRect().width < 64);
    // (On a computer a picture opens with a double-click — a single one is too easily made while reading.)
    if (img && allImages.length && getSettings().pictureZoom && !(linkOf && small) && !document.documentElement.classList.contains('pc')) { const idx = allImages.findIndex((im) => im.anchor === img.id); if (idx >= 0) { e.preventDefault(); showGallery(idx); return; } }
    if ((e.target as HTMLElement).closest('a')) diagLeaveIntent('link', true);
    if (linkOf) { e.preventDefault(); back.remember(); scrollToAnchor(linkOf.dataset.krAnchor!); return; }
    // A link as the book wrote it — a web novel's note (`#fn1`), an empty `#`, a Markdown or HTML book's `#part` or
    // `other.html`: followed, the address's fragment is the app's route (`#fn1` is the library's) and another page
    // of the app starts it again — the book closed under the reader's finger. It goes to its place in the book when
    // the book has one; else nothing happens. (Links to other sites open outside, as before.)
    const own = (e.target as HTMLElement).closest('a[href]') as HTMLAnchorElement | null;
    if (own && staysInApp(own)) {
      e.preventDefault();
      const at = placeOfLink(own);
      if (at) { back.remember(); scrollToAnchor(at); }
      return;
    }
    if ((e.target as HTMLElement).closest('a, button, input, select, mark, .kr-sheet-tabs')) return;
    if (selecting()) return;
    // Tap zones on touch screens (nine of them, each given its action in the options; by default the lower
    // third turns to the next screen, the upper to the previous, the middle shows or hides the chrome).
    // (On a phone only, where the options offer them: a computer's click — a zone's action synced from the phone
    // included — shows or hides the bars, as ever. src/platform.ts.)
    if (getSettings().tapToTurn && onPhone()) {
      const sr = scroll.getBoundingClientRect(); const x = (e.clientX - sr.left) / sr.width, y = (e.clientY - sr.top) / sr.height;
      const col = x < 1 / 3 ? 0 : x < 2 / 3 ? 1 : 2, row = y < 0.22 ? 0 : y < 0.62 ? 1 : 2;
      const action = (getSettings().tapZones ?? [])[row * 3 + col] ?? 'menu';
      if (action !== 'menu') { tapAction(action); return; }
    }
    const on = root.classList.toggle('immersive');
    if (nativePlatform() === 'android' || nativePlatform() === 'ios') void setImmersive(on || getSettings().hideSystemBars);
  });

  onDispose(attachEdgeBrightness(scroll));
  onDispose(attachPinchText(scroll));
  onDispose(attachRuler(root, scroll));
  // Ctrl + mouse wheel changes the text size (desktop).
  scroll.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); const d = e.deltaY < 0 ? 1 : -1; updateSettings({ fontSize: Math.min(40, Math.max(12, getSettings().fontSize + d)) }); }, { passive: false });
  /** A screen forward or back, with the turn shown as set (a slide or a fade of the text). */
  function turnScreen(dir: 1 | -1): void {
    const page = scroll.getBoundingClientRect().height * 0.88;
    const anim = getSettings().turnAnimation;
    if (anim !== 'none') { flow.classList.remove('turn-next', 'turn-prev', 'turn-fade'); void flow.offsetWidth; flow.classList.add(anim === 'fade' ? 'turn-fade' : dir > 0 ? 'turn-next' : 'turn-prev'); }
    readerScroll({ by: page * dir, smooth: anim === 'none' });
  }
  function tapAction(a: string): void {
    if (a === 'next') turnScreen(1); else if (a === 'prev') turnScreen(-1);
    else if (a === 'none') return;
    else document.dispatchEvent(new CustomEvent('kr:command', { detail: a === 'autoScroll' ? 'scroll' : a }));
  }
  const onCommand = (e: Event) => {
    const c = (e as CustomEvent<string>).detail;
    if (c === 'scroll') { toggleAutoScroll(); return; }
    if (c === 'search') openSearch(); else if (c === 'options') openOptions(); else if (c === 'toc') openContents('toc'); else if (c === 'bookmark') void addBookmark();
    else if (c === 'translate') translator.toggleUi(); else if (c === 'speak') { if (speaking) stopSpeaking(); else { const cur = currentLocator(); if (cur) speak([], { doc: cur.doc, index: cur.loc.block ?? 0 }); } }
    else if (c === 'fullscreen') { void toggleFullscreen(root); }
    // (Day and night swapped with one tap — ReadEra's top-left corner: the chosen theme and the night theme take turns.)
    else if (c === 'dayNight') { const st = getSettings(); const night = st.nightTheme && st.theme === st.nightTheme; updateSettings(night ? { theme: (st.dayTheme as typeof st.theme) || 'light', nightSchedule: false } : { dayTheme: st.theme, theme: st.nightTheme || 'dark', nightSchedule: false }); }
    else if (c === 'nextChapter' || c === 'prevChapter') { if (chapterMode()) { const k = currentUnitIndex(); readerTurn(c === 'nextChapter' ? k + 1 : k - 1); } }
    else if (c === 'statusLine') updateSettings({ showStatusLine: !getSettings().showStatusLine });
    else if (c === 'glossary') { const bk = bookNow(); void import('../ui/aisheet').then((m) => m.aiSheet({ tab: 'glossary', book: { id: bk.id, title: bk.title } })); }
    else if (c === 'fontUp') updateSettings({ fontSize: Math.min(40, getSettings().fontSize + 1) }); else if (c === 'fontDown') updateSettings({ fontSize: Math.max(12, getSettings().fontSize - 1) });
  };
  document.addEventListener('kr:command', onCommand);
  onDispose(() => document.removeEventListener('kr:command', onCommand));
  // The phone's volume keys and screen edges (Android, as set — src/readkeys.ts): a key turns the page as Space and
  // Shift+Space do (turnPage); sideways swipes turn chapters in the chapter modes, so the edges are kept for them.
  // (With the bars shown the reader is finding his way, not reading: the edges are left to Back.)
  onDispose(readingKeys({ sideways: () => chapterMode(), sounding: () => speaking || (!!aiAudio && !aiAudio.paused), turn: (forward) => turnPage(!forward), barsShown: () => !root.classList.contains('immersive'), root }));

  /* ---------- selection tools ---------- */
  onDispose(attachSelectionToolbar(scroll, {
    search: (text) => openSearch(text), searchBooks: (text) => searchMyBooks(text, (currentLocator()?.doc ?? docs[0]).book.id),
    highlight: (range, text, color) => addHighlight(range, text, color),
    note: (range, text) => addNote(range, text),
    lang: () => currentLocator()?.doc.book.language ?? docs[0]?.book.language,
    speak: (text) => speak([text]),
    textImage: (text, range) => void textImage(text, range),
    // (A rule made from the words: applied at once to the books open — see textrules.)
    glossaryOf: (text) => {
      const bk = currentLocator()?.doc.book ?? docs[0].book; const f = glossMarks?.entryFor(text, bk.id); if (!f) return null;
      const rendering = (() => { const all = sameName(f.entry, f.bookId); return mainTerm(all).to; })();
      return { rendering, open: (rects) => void import('../ui/glosscard').then((m) => m.openGlossCard(f.entry, { rects, bookId: f.bookId, title: bk.title, language: bk.language })) };
    },
    glossary: (text) => { const b = currentLocator()?.doc.book ?? docs[0].book; void import('../ui/aisheet').then((m) => m.aiSheet({ tab: 'glossary', book: { id: b.id, title: b.title }, addFrom: text })); },
    textRule: (text) => { const b = currentLocator()?.doc.book ?? docs[0].book; void import('../ui/textrulesheet').then((m) => m.ruleSheet({ find: text, book: { id: b.id, title: b.title }, made: (r) => { for (const d of docs) if (d.render && (!r.book || r.book === d.book.id)) applyTextRules(d.render.element, d.book.id, [r]); } })); },
  }));

  /** `at`: where the words stand, for one that is no selection (a highlight). */
  async function textImage(text: string, range?: Range, of?: Book, at = range?.cloneRange()): Promise<void> {
    // (Of two books read on end, the one the words stand in, not the one at the top of the screen.)
    const book = of ?? ((range && docForNode(range.commonAncestorContainer)) ?? currentLocator()?.doc ?? docs[0]).book;
    try {
      const picture = pictureNear(range); const on = pictureOnByDefault(picture);
      // (The words as the book sets them, read now — the selection does not last —: drawn so when «Use book formatting» is on.)
      const blocks = styledBlocks(range, getSettings().fontSize);
      // (… and a copy of them, set again beside the page when «Use my reading settings» is on: the picture reads like the page.)
      const page = pageSnap(range, text);
      // (… and, for a quote, without the page's own: readings, the numbers of notes; a verse's halves on one line.)
      const words = (at && (await import('../quote/read')).words(at)) || text;
      const opts = { text, title: book.title, author: book.author, appName: getSettings().snapWatermark ? t('appName') : '', picture: picture ?? undefined, pictureOn: on, blocks, bookFormat: !!blocks?.length && getSettings().snapBookFormat, page, reading: !!page && getSettings().snapReading !== false };
      showSnapshot(await quoteFirst() ? null : await renderTextCanvas(opts), snapName(book.title), book.title, (style, pictureOn, bookFormat, reading) => renderTextCanvas({ ...opts, style, pictureOn: pictureOn ?? on, bookFormat: bookFormat ?? opts.bookFormat, reading: reading ?? opts.reading }), { has: !!picture, on }, undefined, { has: !!blocks?.length }, snapNames(book, opts), { has: !!page }, { text: words, book, app: opts.appName });
    } catch (err) { toast(String((err as Error).message ?? err), 'error'); }
  }

  function addNote(range: Range, text: string): void {
    const sheet = openSheet(t('addNote'), t('close')); sheet.body.classList.add('reads'); sheet.el.classList.add('hl-sheet');
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const ta = h('textarea', { placeholder: t('notePlaceholder'), rows: '4', style: { width: '100%' }, dir: 'auto' }) as HTMLTextAreaElement;
    sheet.body.append(h('p', { class: 'src', dir: 'auto' }, text.length > 160 ? text.slice(0, 160) + '…' : text), ta);
    sheet.actions.append(h('button', { class: 'btn primary small', onclick: async () => { await addHighlight(range, text, getSettings().highlightColor, ta.value.trim() || undefined); sheet.close(); toast(t('noteSaved')); } }, icon('check'), t('done')));
    setTimeout(() => ta.focus(), 100);
  }

  function docForNode(node: Node): OpenDoc | undefined {
    const el = node.nodeType === 1 ? (node as Element) : node.parentElement;
    const wrapper = el?.closest('.kr-doc') as HTMLElement | null;
    return docs.find((d) => d.wrapper === wrapper);
  }

  async function addHighlight(range: Range, text: string, color: HighlightColor, note?: string): Promise<void> {
    const doc = docForNode(range.commonAncestorContainer);
    if (!doc) return;
    const chapter = (range.startContainer.parentElement?.closest('.kr-chapter, .kr-slide, section, .kr-content') as HTMLElement | null);
    // (One that runs on into the next chapter is kept with the whole book; an earlier version looks for it there too.)
    const own = chapter?.id && chapter.contains(range.endContainer) ? chapter : null;
    const scope = own ?? doc.render?.element;
    // Which of the places its words have it is, and the text around it — so it comes back here, not at the first.
    const place = scope ? textPlace(scope, range, text) : {};
    const hl: Highlight = { id: uid(), text, anchor: own?.id || undefined, ...place, color, note, ...(note ? { noteAt: Date.now() } : {}), createdAt: Date.now() };
    const marks = wrapRange(range, 'kr-hl', hl.color, hl.id);
    if (note) marks.forEach((m) => { m.title = note; m.classList.add('has-note'); });
    doc.book.highlights = [...(doc.book.highlights ?? []), hl]; scheduleSync();
    await db.updateBook(doc.book.id, (b) => { b.highlights = doc.book.highlights; });
    if (note) renumberNotes(doc);
    panel.refresh();
    updateSettings({ highlightColor: color });
    if (!note) toast(t('highlight'));
  }

  /** The highlights' marks taken off the text (the text itself as it was), to be put on again. */
  function unmarkHighlights(doc: OpenDoc): void {
    doc.wrapper.querySelectorAll('mark.kr-hl').forEach((m) => m.replaceWith(...m.childNodes));
    doc.wrapper.querySelectorAll('.kr-note-badge').forEach((b) => b.remove());
  }

  /** Numbered bubbles after highlights that carry a note, numbered in creation order per book. */
  function renumberNotes(doc: OpenDoc): void {
    doc.wrapper.querySelectorAll('.kr-note-badge').forEach((b) => b.remove());
    const noted = (doc.book.highlights ?? []).filter((x) => x.note).sort((a, b) => a.createdAt - b.createdAt);
    noted.forEach((hl, i) => {
      const marks = doc.wrapper.querySelectorAll(`mark[data-hl="${hl.id}"]`);
      const last = marks[marks.length - 1];
      if (!last) return;
      last.after(h('sup', { class: 'kr-note-badge', dataset: { hl: hl.id }, title: hl.note!, role: 'button', tabindex: '0' }, localDigits(i + 1)));
    });
  }

  // Tapping a highlight or a note bubble: change colour, edit note, or remove.
  flow.addEventListener('click', (e) => {
    const mark = (e.target as HTMLElement).closest('mark.kr-hl, .kr-note-badge') as HTMLElement | null;
    if (!mark || selecting()) return;
    const doc = docForNode(mark); const id = mark.dataset.hl;
    const hl = doc?.book.highlights.find((x) => x.id === id);
    if (!doc || !hl) return;
    e.stopPropagation();
    const sheet = openSheet(t('highlight'), t('close')); sheet.body.classList.add('reads'); sheet.el.classList.add('hl-sheet');
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const ta = h('textarea', { placeholder: t('notePlaceholder'), rows: '3', style: { width: '100%' }, dir: 'auto' }) as HTMLTextAreaElement;
    ta.value = hl.note ?? '';
    // (A colour picked ends the sheet as «Done» does: what was typed is kept. A note emptied is taken out by «Done» alone, which offers it back.)
    const noteTyped = (): boolean => !!ta.value.trim() && ta.value.trim() !== hl.note;
    const noteIn = (): void => { hl.note = ta.value.trim() || undefined; hl.noteAt = stampAfter(hl.noteAt); scheduleSync(); doc.wrapper.querySelectorAll(`mark[data-hl="${id}"]`).forEach((m) => { (m as HTMLElement).title = hl.note ?? ''; m.classList.toggle('has-note', !!hl.note); }); };
    sheet.body.append(h('p', { class: 'src', dir: 'auto' }, hl.text.length > 200 ? hl.text.slice(0, 200) + '…' : hl.text),
      colorDots(async (cid) => { const typed = noteTyped(); if (typed) noteIn(); hl.color = cid; doc.wrapper.querySelectorAll(`mark[data-hl="${id}"]`).forEach((m) => ((m as HTMLElement).dataset.color = cid)); await db.updateBook(doc.book.id, (b) => { b.highlights = doc.book.highlights; }); if (typed) renumberNotes(doc); panel.refresh(); sheet.close(); }, hl.color),
      ta);
    sheet.actions.append(
      h('button', { class: 'btn danger small', onclick: async () => { await removeHighlight(doc, hl.id); panel.refresh(); sheet.close(); } }, icon('trash'), t('removeHighlight')),
      h('button', { class: 'btn small', onclick: () => { const ms = doc.wrapper.querySelectorAll(`mark[data-hl="${id}"]`), r = document.createRange(); if (ms.length) { r.setStartBefore(ms[0]); r.setEndAfter(ms[ms.length - 1]); } sheet.close(); void textImage(hl.text, undefined, doc.book, r); } }, icon('images'), t('textAsImage')),
      h('button', { class: 'btn primary small', onclick: async () => { const was = hl.note; noteIn(); await db.updateBook(doc.book.id, (b) => { b.highlights = doc.book.highlights; }); renumberNotes(doc); panel.refresh(); sheet.close(); if (was && !hl.note) noteUndo(doc, hl.id, was); else toast(t('noteSaved')); } }, icon('check'), t('done')));
  }, true);

  // Tapping a name of the glossary (phone) or clicking it (computer): its entry opens beside it. The tap is taken whole — the page
  // does not turn and the bars do not toggle; a tap anywhere else is as ever, a long press still selects.
  const openNameCard = (hit: NameHit, rects: DOMRect[]): void => void import('../ui/glosscard').then((m) => m.openGlossCard(hit.entry, { rects, bookId: hit.bookId, title: hit.title, language: hit.language }));
  flow.addEventListener('click', (e) => {
    if (!glossMarks || getSettings().glossTap === false) return;
    if ((e.target as HTMLElement).closest('a, button, input, select, mark, img, .kr-note-badge, .kr-sheet-tabs')) return;
    if (selecting()) return;
    const hit = glossMarks.hitAt(e.clientX, e.clientY); if (!hit) return;
    e.preventDefault(); e.stopImmediatePropagation(); openNameCard(hit, hit.rects());
  }, true);

  function applyHighlights(doc: OpenDoc): void {
    const whole = doc.render?.element;
    if (!whole) return;
    // (A book made a chapter first: the highlights of the chapters made are put on at once, in their own chapter only;
    // the others — and one across chapters — once the whole book is.)
    const part = early?.doc === doc ? early : null;
    const read = new Map<Element, Flat>();   // (each chapter's text read once for all of its highlights, then let go)
    for (const hl of doc.book.highlights ?? []) {
      if (part?.applied.has(hl.id)) continue;
      const own = hl.anchor ? document.getElementById(hl.anchor) : null;
      const inOwn = own && whole.contains(own) ? own : null;
      if (part && !part.done) {
        if (!inOwn || inOwn.closest('.kr-shell')) continue;
        const r = findTextRange(inOwn, hl.text, hl, read);
        if (r) { const marks = wrapRange(r, 'kr-hl', hl.color, hl.id); if (hl.note) marks.forEach((m) => { m.title = hl.note!; m.classList.add('has-note'); }); part.applied.add(hl.id); }
        continue;
      }
      // (Which place it was is counted in its own chapter: elsewhere only the text around it tells.)
      const near = { before: hl.before, after: hl.after };
      let range = findTextRange(inOwn ?? whole, hl.text, inOwn || !hl.anchor ? hl : near, read);
      // (One across chapters, kept by an earlier version with the chapter it starts in: looked for in the whole book.)
      if (!range && inOwn) range = findTextRange(whole, hl.text, near, read);
      // (Its words put right since, in a corrected copy: where they stood.)
      if (!range) range = (inOwn && findWhereItStood(inOwn, hl.text, near, read)) || findWhereItStood(whole, hl.text, near, read);
      if (range) { const marks = wrapRange(range, 'kr-hl', hl.color, hl.id); if (hl.note) marks.forEach((m) => { m.title = hl.note!; m.classList.add('has-note'); }); }
    }
    renumberNotes(doc);
  }

  /** To a highlight's words, or to its chapter when they are not in the book any more. */
  function toHighlight(doc: OpenDoc, hl: Highlight, flash = true): void {
    const m = doc.wrapper.querySelector<HTMLElement>(`mark[data-hl="${hl.id}"]`); if (m && !m.id) m.id = `hl-${hl.id}`;
    const to = m?.id ?? hl.anchor; if (to) scrollToAnchor(to, flash);
  }

  async function removeHighlight(doc: OpenDoc, id: string): Promise<void> {
    const was = doc.book.highlights.find((x) => x.id === id);
    document.getSelection()?.removeAllRanges();   // (what is left shown as it now is, no selection over it)
    doc.wrapper.querySelectorAll(`mark[data-hl="${id}"]`).forEach((m) => m.replaceWith(...m.childNodes));
    void markDeleted(id);
    doc.book.highlights = (doc.book.highlights ?? []).filter((x) => x.id !== id);
    await db.updateBook(doc.book.id, (b) => { b.highlights = doc.book.highlights; });
    renumberNotes(doc);
    // (Undo: it comes back — its note with it — under a new id: src/undoitems.ts.)
    if (was) offerPutBack(t('hlRemoved'), doc.book.id, 'highlights', was, (b) => highlightsNow(doc, b), () => doc.wrapper.isConnected);
  }
  /** The book's highlights as stored now (an undo, a redo): marked again, the panel redrawn. */
  function highlightsNow(doc: OpenDoc, b: { highlights: Highlight[] } | undefined): void {
    if (!b || !doc.wrapper.isConnected) return;
    doc.book.highlights = b.highlights;
    unmarkHighlights(doc); applyHighlights(doc); panel.refresh();
  }
  /** A highlight's note cleared: Undo writes it back. */
  function noteUndo(doc: OpenDoc, id: string, note: string): void {
    offerNoteBack(t('noteDeleted'), doc.book.id, 'highlights', id, note, (b) => highlightsNow(doc, b), () => doc.wrapper.isConnected);
  }

  /* ---------- bookmarks ---------- */
  async function addBookmark(): Promise<void> {
    const cur = currentLocator();
    if (!cur) return;
    const block = cur.doc.allBlocks[cur.loc.block ?? 0];
    const excerpt = (block?.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
    const bm: Bookmark = { id: uid(), label: labelFor(cur.doc, cur.loc.block ?? 0), excerpt, locator: cur.loc, createdAt: Date.now() };
    cur.doc.book.bookmarks = [...(cur.doc.book.bookmarks ?? []), bm];
    await db.updateBook(cur.doc.book.id, (b) => { b.bookmarks = cur.doc.book.bookmarks; });
    toast(t('bookmarkAdded'));
    panel.refresh();
  }

  /* ---------- panel: contents / bookmarks / highlights ---------- */
  function openContents(tab: 'toc' | 'bookmarks' | 'highlights' | 'notes'): void {
    // (Docked on a computer, it is opened again with the next book — until it is closed.)
    try { if (SidePanel.canDock()) localStorage.setItem(DOCK_KEY, tab); } catch { /* private mode */ }
    panel.open(t('contents'), [
      { id: 'toc', label: t('contents'), render: (body) => {
        const cur = currentLocator();
        const curLabel = cur ? labelFor(cur.doc, cur.loc.block ?? 0) : '';
        for (const doc of docs) {
          const ul = h('ul', { class: 'toc-list' });
          if (docs.length > 1) body.append(h('div', { class: 'toc-book', dir: 'auto' }, doc.book.title));
          body.append(h('ul', { class: 'toc-list' }, h('li', null, h('button', { type: 'button', onclick: () => { scrollToAnchor(doc.wrapper.id, false); panel.dismiss(); } }, icon('books'), doc.book.title))));
          const toc = doc.render?.toc ?? [];
          if (!toc.length) body.append(h('p', { style: { color: 'var(--text-dim)', padding: '0 10px', fontSize: '13px' } }, t('noContents')));
          // Each entry's length: minutes at the reader's pace (or a usual one), from the words up to the next entry.
          const speed = trackers.get(doc)?.speed() || 200;
          const starts = toc.map((it) => { const el = document.getElementById(it.anchor); return el ? firstBlockFrom(doc.allBlocks, el) : -1; });
          const cum: number[] = [0]; for (const b of doc.allBlocks) cum.push(cum[cum.length - 1] + wordCount(b));
          const lengthOf = (i: number) => { const a = starts[i]; if (a < 0) return 0; let j = i + 1; while (j < starts.length && (starts[j] < 0 || starts[j] <= a)) j++; const b = j < starts.length ? starts[j] : doc.allBlocks.length; return Math.round((cum[b] - cum[a]) / speed); };
          toc.forEach((item, i) => { const mins = lengthOf(i); ul.append(h('li', { class: `depth-${Math.min(3, item.depth)}` }, h('button', { type: 'button', class: cur?.doc === doc && item.label === curLabel ? 'current' : '', dir: 'auto', onclick: () => { back.remember(); scrollToAnchor(item.anchor, false); panel.dismiss(); } }, h('span', { class: 'toc-label' }, shownName(item.label)), mins > 0 ? h('span', { class: 'toc-len' }, t('minutes', { n: localDigits(mins) })) : null))); });
          body.append(ul);
          // (The translation on: each title translated, its original beneath.)
          const labels = toc.map((x) => x.label);
          void translator.titles(doc.book.id, labels).then((tr) => { if (!Object.keys(tr).length) return; ul.querySelectorAll<HTMLElement>('.toc-label').forEach((sp, i) => { const x = tr[labels[i]]; if (!x) return; const both = (getSettings().aiTitles ?? 'both') === 'both'; sp.replaceChildren(h('span', { dir: 'auto' }, x), ...(both ? [h('span', { class: 'toc-orig', dir: 'auto' }, labels[i])] : [])); }); });
        }
        findInContents(body);
        body.querySelector('.current')?.scrollIntoView({ block: 'center' });
      } },
      { id: 'bookmarks', label: t('bookmarks'), render: (body) => {
        const all = docs.flatMap((d) => (d.book.bookmarks ?? []).map((bm) => ({ doc: d, bm }))).sort((a, b) => b.bm.createdAt - a.bm.createdAt);
        if (!all.length) { body.append(h('p', { class: 'center' }, t('noBookmarks'))); return; }
        body.append(h('ul', { class: 'plain-list' }, ...all.map(({ doc, bm }) => h('li', null,
          h('button', { type: 'button', style: { flex: '1', flexDirection: 'column', alignItems: 'stretch' }, onclick: () => { back.remember(); scrollToLocator(bm.locator); panel.dismiss(); } },
            h('span', { dir: 'auto' }, bm.label), h('span', { class: 'meta', dir: 'auto' }, (docs.length > 1 ? doc.book.title + ' · ' : '') + (bm.excerpt ?? ''))),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { void markDeleted(bm.id); doc.book.bookmarks = doc.book.bookmarks.filter((x) => x.id !== bm.id); await db.updateBook(doc.book.id, (b) => { b.bookmarks = doc.book.bookmarks; }); panel.refresh(); offerPutBack(t('bookmarkDeleted'), doc.book.id, 'bookmarks', bm, (b) => { if (b) { doc.book.bookmarks = b.bookmarks; panel.refresh(); } }, () => doc.wrapper.isConnected); } }, icon('trash'))))));
      } },
      { id: 'notes', label: t('notes'), render: (body) => {
        const all = docs.flatMap((d) => (d.book.highlights ?? []).filter((x) => x.note).sort((a, b) => a.createdAt - b.createdAt).map((hl, i) => ({ doc: d, hl, n: i + 1 })));
        if (!all.length) { body.append(h('p', { class: 'center' }, t('noNotes'))); return; }
        body.append(h('ul', { class: 'plain-list' }, ...all.map(({ doc, hl, n }) => h('li', null,
          h('button', { type: 'button', style: { flex: '1', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }, onclick: () => { toHighlight(doc, hl); panel.dismiss(); } },
            h('span', { style: { display: 'flex', gap: '8px', alignItems: 'baseline' } }, h('sup', { class: 'kr-note-badge static' }, localDigits(n)), h('span', { dir: 'auto', class: 'meta' }, hl.text.length > 120 ? hl.text.slice(0, 120) + '…' : hl.text)),
            h('span', { dir: 'auto' }, hl.note!)),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { const was = hl.note; hl.note = undefined; hl.noteAt = stampAfter(hl.noteAt); scheduleSync(); doc.wrapper.querySelectorAll(`mark[data-hl="${hl.id}"]`).forEach((m) => { (m as HTMLElement).title = ''; m.classList.remove('has-note'); }); await db.updateBook(doc.book.id, (b) => { b.highlights = doc.book.highlights; }); renumberNotes(doc); panel.refresh(); if (was) noteUndo(doc, hl.id, was); } }, icon('trash'))))));
      } },
      { id: 'highlights', label: t('highlights'), render: (body) => {
        const all = docs.flatMap((d) => (d.book.highlights ?? []).map((hl) => ({ doc: d, hl }))).sort((a, b) => b.hl.createdAt - a.hl.createdAt);
        if (!all.length) { body.append(h('p', { class: 'center' }, t('noHighlights')));  return; }
        body.append(h('ul', { class: 'plain-list' }, ...all.map(({ doc, hl }) => h('li', null,
          h('button', { type: 'button', style: { flex: '1' }, onclick: () => { toHighlight(doc, hl); panel.dismiss(); } },
            h('mark', { class: 'kr-hl', 'data-color': hl.color, dir: 'auto', style: { fontFamily: 'var(--font-read)' } }, hl.text.length > 160 ? hl.text.slice(0, 160) + '…' : hl.text)),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { await removeHighlight(doc, hl.id); panel.refresh(); } }, icon('trash'))))));
      } },
    ], tab, { dock: true });
  }

  /* ---------- search ---------- */
  function clearSearchMarks(): void {
    const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    reg?.delete('kr-search');
    reg?.delete('kr-search-current');
  }
  onDispose(clearSearchMarks);

  // Searching the book. Each chapter's text nodes are gathered once and their search forms (harakat, tatweel
  // and letter variants aside — normalizeForSearch) joined into one string, kept from one search to the next and
  // made ahead in idle moments; a search is then a scan of a few long strings — a book of fifteen million letters
  // in a fraction of a second — run in slices between frames, handing over its hits as it goes, so the page stays
  // live and the first results show at once. A chapter whose text changes (a highlight added) is gathered again.
  // (The nodes of one paragraph are joined as they read — "the <b>quick</b> fox", a word across a highlight's edge,
  // ruby's base without its reading — so a phrase is found across them; a line break marks where one block ends
  // and the next begins, or a <br>, so no phrase is made of the end of one and the start of the next.)
  interface ChapterIndex { nodes: Text[]; brk: Uint8Array; parts: string[]; starts: number[]; next: number; len: number; text: string | null; dirty: boolean }
  const chapterIndexes = new WeakMap<Element, ChapterIndex>();
  const watched = new WeakSet<Element>();
  function unitsOf(doc: OpenDoc): Element[] {
    const content = doc.render?.element; if (!content) return [];
    if (!watched.has(content)) {
      watched.add(content);
      const obs = new MutationObserver((muts) => { for (const m of muts) { const el = (m.target instanceof Element ? m.target : m.target.parentElement)?.closest('.kr-chapter') ?? content; const ix = chapterIndexes.get(el); if (ix) ix.dirty = true; } });
      obs.observe(content, { childList: true, subtree: true, characterData: true }); onDispose(() => obs.disconnect());
    }
    return doc.chapters.length ? doc.chapters : [content];
  }
  const INLINE = /^(a|abbr|b|bdi|bdo|big|cite|code|data|del|dfn|em|font|i|ins|kbd|label|mark|q|rb|rtc|ruby|s|samp|small|span|strike|strong|sub|sup|time|tt|u|var)$/;
  /** A chapter's text nodes, and before which of them a block (or a line) begins. */
  function textNodesUnder(el: Element): { nodes: Text[]; brk: Uint8Array } {
    // (Style and script elements are stepped over whole, rather than every text node asking for its ancestors.)
    // (Readings — furigana, pinyin — stepped over too: a search is for the text; and the numbers of the notes'
    // bubbles and the marks of a Shamela book's printed pages, which are not the book's.)
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT, { acceptNode: (n) => n.nodeType === Node.TEXT_NODE ? NodeFilter.FILTER_ACCEPT : /^(style|script|rt|rp)$/.test((n as Element).localName) || /(^| )kr-(note-badge|page-mark)( |$)/.test((n as Element).getAttribute('class') ?? '') ? NodeFilter.FILTER_REJECT : (n as Element).localName === 'br' ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP });
    const nodes: Text[] = []; const brk: number[] = []; let node: Node | null;
    let lastParent: Element | null = null, lastBlock: Element | null = null, lineBreak = false;
    while ((node = walker.nextNode())) {
      if (node.nodeType !== Node.TEXT_NODE) { lineBreak = true; continue; }
      const parent = node.parentElement;
      let block: Element | null = lastBlock;
      if (parent !== lastParent) { block = parent; while (block && block !== el && INLINE.test(block.localName)) block = block.parentElement; lastParent = parent; }
      brk.push(nodes.length && (lineBreak || block !== lastBlock) ? 1 : 0);
      nodes.push(node as Text); lastBlock = block; lineBreak = false;
    }
    return { nodes, brk: Uint8Array.from(brk) };
  }
  /** The index of a chapter, built as far as `until` allows (null when more remains; call again). */
  function chapterIndex(el: Element, until = Infinity): ChapterIndex | null {
    let ix = chapterIndexes.get(el);
    if (!ix || ix.dirty) { const { nodes, brk } = textNodesUnder(el); ix = { nodes, brk, parts: [], starts: [], next: 0, len: 0, text: null, dirty: false }; chapterIndexes.set(el, ix); }
    if (ix.text !== null) return ix;
    for (; ix.next < ix.nodes.length; ix.next++) {
      if ((ix.next & 31) === 0 && performance.now() > until) return null;
      // (A line's end in the file is a space on the page: '\n' here is a block's end alone.)
      const form = searchFormOf(flat(ix.nodes[ix.next].data));
      if (ix.brk[ix.next]) { ix.parts.push('\n'); ix.len++; }
      ix.starts.push(ix.len); ix.parts.push(form); ix.len += form.length;
    }
    ix.text = ix.parts.join('');
    return ix;
  }
  /** The chapter's text as written, for what is looked for so (src/textmatch.ts Term.raw), and where each node begins. */
  function writtenText(ix: ChapterIndex): { text: string; starts: number[] } {
    const parts: string[] = [], starts: number[] = []; let len = 0;
    ix.nodes.forEach((n, k) => { if (ix.brk[k]) { parts.push('\n'); len++; } const s = flat(n.data); starts.push(len); parts.push(s); len += s.length; });
    return { text: parts.join(''), starts };
  }
  /** Where a letter of a node's search form stands in the node. */
  function formPlaces(ix: ChapterIndex): (k: number, i: number) => number {
    const maps = new Map<number, Int32Array>();
    return (k, i) => { let m = maps.get(k); if (!m) { m = normalizeForSearch(flat(ix.nodes[k].data)).map; maps.set(k, m); } return m[Math.min(m.length - 1, i)]; };
  }
  /** The range of `len` letters at `at` in a chapter's text — its search form or as written, `starts` and `place` being
   *  that text's —, the nodes `a` and `b` it begins and ends in, and where in them. (The last nodes starting at or before
   *  its first and last letters: a hit may run on from one node into the next — across a bold word, a link, a
   *  highlight's edge.) */
  function rangeIn(ix: ChapterIndex, at: number, len: number, starts: number[], place: (k: number, i: number) => number): { range: Range; a: number; b: number; s: number; e: number } {
    const nodeAt = (pos: number) => { let lo = 0, hi = starts.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (starts[m] <= pos) lo = m; else hi = m - 1; } return lo; };
    const a = nodeAt(at), b = nodeAt(at + len - 1), s = place(a, at - starts[a]), e = place(b, at + len - starts[b]);
    const range = document.createRange(); range.setStart(ix.nodes[a], s); range.setEnd(ix.nodes[b], e);
    return { range, a, b, s, e };
  }
  const yieldToPage = (): Promise<void> => new Promise((r) => { const sch = (window as Window & { scheduler?: { yield?(): Promise<void> } }).scheduler; if (sch?.yield) void sch.yield().then(r); else setTimeout(r, 0); });
  /** Run `query` through the book, calling `onHits` with each slice's hits; resolves to all of them. */
  /** The search across languages (a book translated, wholly or in part): each paragraph's original and its
   *  translation looked through — one, the other or both, as chosen. */
  const searchPairs = (query: string, mode: 'both' | 'orig' | 'tr', onHits?: (hits: PairHit[]) => void, live?: () => boolean): Promise<PairHit[]> => eachWay(query, (term) => pairsBy(term, mode, onHits, live), live);
  async function pairsBy(term: Term, mode: 'both' | 'orig' | 'tr', onHits?: (hits: PairHit[]) => void, live?: () => boolean): Promise<PairHit[]> {
    const hits: PairHit[] = [];
    await translator.load(docs.map((d) => d.book.id));
    let since = performance.now();
    const find = (text: string): [number, number] | null => {
      const raw = flat(text), n = term.raw ? null : normalizeForSearch(raw); const m = term.next(n ? n.text : raw, 0); if (!m) return null;
      return n ? [n.map[m[0]], n.map[Math.min(n.map.length - 1, m[0] + m[1])]] : [m[0], m[0] + m[1]];
    };
    for (const doc of docs) {
      const all = doc.allBlocks.length ? doc.allBlocks : doc.blocks; let batch: PairHit[] = [];
      for (let bi = 0; bi < all.length && hits.length < 500; bi++) {
        const block = all[bi]; if (block.tagName === 'IMG') continue;
        const p = translator.pairOf(block, doc.book.id); if (!p.orig) continue;
        const inOrig = mode !== 'tr' ? find(p.orig) : null; const inTr = mode !== 'orig' && p.tr ? find(p.tr) : null;
        if (!inOrig && !inTr) continue;
        const hit: PairHit = { bookId: doc.book.id, label: labelFor(doc, bi), pct: all.length ? (bi / all.length) * 100 : 0, block, orig: p.orig, tr: p.tr, inOrig, inTr };
        hits.push(hit); batch.push(hit);
        if (performance.now() - since > 12) { if (batch.length) { onHits?.(batch); batch = []; } await yieldToPage(); since = performance.now(); if (live && !live()) return hits; }
      }
      if (batch.length) onHits?.(batch);
    }
    return hits;
  }
  function goToPair(hit: PairHit): void {
    back.remember(); revealElement(hit.block); readerMoves();
    requestAnimationFrame(() => { settleLines(hit.block, true); settleLines(hit.block); const sr = scroll.getBoundingClientRect(); const r = hit.block.getBoundingClientRect(); readerScroll({ by: r.top - sr.top - sr.height * 0.3 }); hit.block.classList.add('kr-flash'); setTimeout(() => hit.block.classList.remove('kr-flash'), 1600); scheduleSave(); });
  }
  /** A search of this book, kept until the next: its hits (ranges, five hundred at a time), how many there are in all, where
   *  the listing stopped, the one gone to; whether it is still going on, and the panel showing it. */
  interface FlowSearch { q: string; rules?: Rules; term: Term | null; hits: SearchHit[]; total: number; rest: { doc: number; unit: number; from: number; label: string } | null; at: number; running: boolean; off: boolean; paint?: () => void; done: Promise<unknown> }
  let sought: FlowSearch | null = null; onDispose(() => { if (sought) sought.off = true; });
  const markFound = (s: FlowSearch): void => {
    const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
    const HL = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
    if (reg && HL) reg.set('kr-search', new HL(...s.hits.map((x) => x.range)));
  };
  function searchFlow(q: string, rules?: Rules): FlowSearch {
    if (sought) sought.off = true;
    clearSearchMarks(); found.hide();
    const s: FlowSearch = { q, rules, term: null, hits: [], total: 0, rest: null, at: -1, running: true, off: false, done: Promise.resolve() }; sought = s;
    s.done = eachWay(q, async (term) => { s.term = term; s.hits = []; s.total = 0; s.rest = null; await flowBy(s, term); return s.hits; }, () => !s.off, rules).then(() => { if (!s.off) { s.running = false; markFound(s); s.paint?.(); } });
    return s;
  }
  /** Look through the book — from where the listing stopped, when it did —, five hundred hits (more) kept with their places and
   *  words; the first time the rest are counted too, so the number said is the number there is. `upTo`: as many more as
   *  there are before that place, and the one at it. */
  async function flowBy(s: FlowSearch, term: Term, upTo?: Range): Promise<void> {
    const from = s.rest, limit = s.hits.length + 500, SLICE = 600000;   // letters looked through between two breaths
    s.rest = null; let done = 0;
    const breathe = async (): Promise<boolean> => { s.paint?.(); await yieldToPage(); return s.off; };
    for (let di = from?.doc ?? 0; di < docs.length; di++) {
      const doc = docs[di], all = doc.allBlocks.length ? doc.allBlocks : doc.blocks, units = unitsOf(doc);
      for (let ui = di === from?.doc ? from.unit : 0; ui < units.length; ui++) {
        const unit = units[ui];
        // (A chapter not indexed yet is indexed now, a slice at a time.)
        let ix = chapterIndex(unit, performance.now() + 12);
        while (!ix) { if (await breathe()) return; ix = chapterIndex(unit, performance.now() + 12); }
        const { text, starts } = term.raw ? writtenText(ix) : { text: ix.text!, starts: ix.starts }; done += text.length;
        const place = term.raw ? (_k: number, i: number) => i : formPlaces(ix);
        for (let m = term.next(text, from && di === from.doc && ui === from.unit ? from.from : 0); m; m = term.next(text, m[0] + m[1])) {
          if (s.rest) { s.total++; continue; }
          const { range, a, b, s: s0, e } = rangeIn(ix, m[0], m[1], starts, place);
          const startNode = ix.nodes[a], endNode = ix.nodes[b];
          if (!startNode.isConnected || !endNode.isConnected) continue;
          const block = startNode.parentElement?.closest(BLOCK_SELECTOR) as HTMLElement | null;
          const bi = block ? Math.max(0, blockIndexOf(doc, block)) : 0, label = labelFor(doc, bi);
          if (s.hits.length >= limit && !(upTo && range.compareBoundaryPoints(Range.END_TO_START, upTo) < 0)) { s.rest = { doc: di, unit: ui, from: m[0], label }; if (from) return; s.total++; continue; }
          // (The words around it, from the same paragraph.)
          let match = a === b ? startNode.data.slice(s0, e) : startNode.data.slice(s0);
          for (let k = a + 1; k <= b; k++) match += k === b ? endNode.data.slice(0, e) : ix.nodes[k].data;
          let before = startNode.data.slice(0, s0); for (let k = a; k > 0 && !ix.brk[k] && before.length <= 60; k--) before = ix.nodes[k - 1].data + before;
          let after = endNode.data.slice(e); for (let k = b + 1; k < ix.nodes.length && !ix.brk[k] && after.length <= 60; k++) after += ix.nodes[k].data;
          s.hits.push({ bookId: doc.book.id, label, pct: all.length ? (bi / all.length) * 100 : 0, match, ...wordsAround(before, after), range }); if (!from) s.total++;
        }
        if (done >= SLICE) { done = 0; if (await breathe()) return; }
      }
    }
  }
  /** The next five hundred, after those listed (or up to a place: flowBy). */
  const listMore = async (s: FlowSearch, upTo?: Range): Promise<void> => {
    if (!s.rest || !s.term || s.running) return;
    s.running = true; await flowBy(s, s.term, upTo); if (s.off) return;
    s.running = false; markFound(s); s.paint?.();
  };
  const found = hitBar(root, { open: () => openSearch(sought?.q), step: (by) => void step(by), close: clearSearchMarks }); onDispose(() => found.hide());
  /** Go to the i-th hit, with the bar over the page to go on from it. `far`: from elsewhere, so the place left is kept to come
   *  back to — not at every step from one to the next. */
  async function showFlowHit(i: number, far: boolean): Promise<void> {
    let s = sought; if (!s?.hits.length) return;
    const gone = (r: Range) => r.collapsed || !r.startContainer.isConnected;
    // (The text laid out afresh since — another font, a chapter fetched —: looked for again.)
    if (gone(s.hits[Math.min(i, s.hits.length - 1)].range)) { const { paint } = s; s = searchFlow(s.q, s.rules); s.paint = paint; await s.done; if (s.off || !s.hits.length) return; i = Math.min(i, s.hits.length - 1); }
    s.at = i; const hit = s.hits[i]; goToHit(hit.range, far); found.show(i, s.total, hit.label, () => hit.range.getBoundingClientRect()); s.paint?.();
  }
  async function step(by: 1 | -1): Promise<void> {
    const s = sought; if (!s?.hits.length) return;
    let i = s.at + by; if (i >= s.hits.length && s.rest) { await listMore(s); if (s.off) return; }
    if (i >= s.hits.length) i = 0; else if (i < 0) i = s.hits.length - 1;
    await showFlowHit(i, s.at < 0);
  }
  /** Come from a result of the search across books (`range`: where it was found here): the same words looked for in this book,
   *  so its own search and its bar go on from there. */
  async function hitsRound(j: SearchJump, range: Range): Promise<void> {
    const { q, rules } = soughtBy(j), s = searchFlow(q, rules); lastFlowQ = q; await s.done; if (s.off) return;
    const seek = () => s.hits.findIndex((x) => x.range.compareBoundaryPoints(Range.START_TO_END, range) > 0);   // (the first that ends after the place begins)
    let i = seek(); if (i < 0 && s.rest) { await listMore(s, range); if (s.off) return; i = seek(); }
    if (i < 0) i = s.hits.length;
    // (Words over a paragraph's end are none to the search of the open book: that place is put among its hits.)
    if (!s.hits[i] || s.hits[i].range.compareBoundaryPoints(Range.END_TO_START, range) >= 0) {
      const el = range.startContainer.parentElement?.closest(BLOCK_SELECTOR) as HTMLElement | null, bi = el ? Math.max(0, blockIndexOf(docs[0], el)) : 0;
      s.hits.splice(i, 0, { bookId: j.id, label: labelFor(docs[0], bi), pct: docs[0].allBlocks.length ? (bi / docs[0].allBlocks.length) * 100 : 0, match: j.match, before: j.before, after: j.after, range }); s.total++;
    }
    s.at = i; markFound(s); found.show(i, s.total, s.hits[i].label, () => range.getBoundingClientRect()); s.paint?.();
  }
  // The indexes are made ahead, in idle moments after the book is open, so the first search is as quick as
  // the next: the whole book is gone through once, a slice at a time.
  {
    let gone = false; onDispose(() => { gone = true; });
    const prep = (deadline?: { timeRemaining(): number }) => {
      if (gone || !reader.isConnected) return;
      const until = performance.now() + (deadline ? Math.min(10, deadline.timeRemaining() - 1) : 5);
      for (const doc of docs) for (const unit of unitsOf(doc)) {
        if (chapterIndex(unit, until)) continue;
        const w = window as Idle; if (w.requestIdleCallback) w.requestIdleCallback(prep, { timeout: 4000 }); else window.setTimeout(prep, 100); return;
      }
    };
    window.setTimeout(prep, 4000);
  }
  // The glossary's names in the text (the chapters are read for them as they are shown; marks drawn through the page's
  // highlight registry, so the text itself is untouched).
  glossMarks = attachGlossMarks(flow, { docs: () => docs.filter((d) => d.render).map((d) => ({ bookId: d.book.id, title: d.book.title, language: d.book.language, root: d.render!.element, units: unitsOf(d) })), textNodes: (u) => textNodesUnder(u) });
  onDispose(() => { glossMarks?.dispose(); glossMarks = null; });

  /** Scroll to a search hit (showing its chapter first when hidden) and mark it. */
  let going = 0;
  function goToHit(range: Range, far = true): void {
    const mine = ++going;
    if (far) back.remember();
    const el = (range.startContainer.parentElement ?? range.startContainer) as HTMLElement;
    const block = (el.closest(BLOCK_SELECTOR) as HTMLElement | null) ?? el;
    revealElement(block); readerMoves();
    requestAnimationFrame(() => {
      settleLines(block, true); settleLines(block);
      // (Far away, the text on the way there has only its height guessed: laid out on arrival, it moves the words — looked
      // at again over the next frames.)
      const bring = (n: number) => {
        const sr = scroll.getBoundingClientRect(), r = range.getBoundingClientRect();
        const by = (r.height ? r : block.getBoundingClientRect()).top - sr.top - sr.height * 0.3;
        if (Math.abs(by) > 1) readerScroll({ by });
        if (n < 8 && (n < 2 || Math.abs(by) > 1)) requestAnimationFrame(() => { if (going === mine && block.isConnected) bring(n + 1); });
      };
      bring(0);
      const reg = (CSS as unknown as { highlights?: Map<string, unknown> }).highlights;
      const HL = (window as unknown as { Highlight?: new (...r: Range[]) => unknown }).Highlight;
      if (reg && HL) reg.set('kr-search-current', new HL(range));
      block.classList.add('kr-flash'); setTimeout(() => block.classList.remove('kr-flash'), 1600);
      scheduleSave();
    });
  }

  let lastFlowQ = '';
  // (One panel's list watched at a time: each opening of the search used to be kept until the book was closed.)
  let rows: HitRows | null = null; onDispose(() => rows?.dispose());
  function openSearch(initial = ''): void {
    if (!initial && searchKeep() && lastFlowQ) initial = lastFlowQ;
    panel.open(t('searchInBook'), [{ id: 'search', label: t('search'), keep: true, render: (body) => {
      const input = h('input', { type: 'search', placeholder: t('searchPlaceholder'), value: initial, 'aria-label': t('searchInBook'), style: { width: '100%' } }) as HTMLInputElement;
      const count = h('div', { style: { color: 'var(--text-dim)', fontSize: '13px', margin: '10px 0' } });
      const list = h('ul', { class: 'plain-list' });
      // (A book translated, wholly or in part: the search can look in the original, the translation, or both —
      // each hit shown with the original above and the translation under it.)
      let langMode: 'both' | 'orig' | 'tr' | null = null;
      const langs = h('div', { class: 'segmented small search-langs', role: 'radiogroup', hidden: true });
      const drawLangs = () => { const tg = (() => { try { return new Intl.DisplayNames([getLang()], { type: 'language' }).of(translator.target()) ?? translator.target(); } catch { return translator.target(); } })();
        langs.replaceChildren(...([['both', t('searchBothLangs')], ['orig', t('searchOriginal')], ['tr', tg]] as ['both' | 'orig' | 'tr', string][]).map(([k, l]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String(langMode === k), onclick: () => { langMode = k; try { localStorage.setItem('kr.searchLang', k); } catch { /* */ } drawLangs(); void run(); } }, l))); };
      void translator.hasTranslations(docs.map((d) => d.book.id)).then((yes) => { if (!yes) return; langMode = (localStorage.getItem('kr.searchLang') as 'both' | null) ?? 'both'; langs.hidden = false; drawLangs(); if (!tooShort(input.value.trim())) void run(); });
      body.append(input, keepToggle(() => { lastFlowQ = ''; }), langs, count, list);
      let timer: number | undefined; let runId = 0;
      // (The end of the first five hundred: the ones after them, on a tap.)
      const goOn = h('button', { type: 'button', class: 'btn tonal hit-goon', hidden: true, onclick: () => { goOn.disabled = true; void (sought && listMore(sought)); } }) as HTMLButtonElement;
      rows?.dispose(); const mine = rows = hitRows(list, body.closest('.panel-body, .panel') ?? body, (i) => {
        const { hits } = sought!, hit = hits[i];
        const li = h('li', { class: 'hit' }, h('button', { type: 'button', style: { flexDirection: 'column', alignItems: 'stretch' }, onclick: () => { if (window.innerWidth < 900) panel.close(); void showFlowHit(i, true); } },
          h('span', { class: 'meta' }, h('bdi', null, hit.label), h('b', { class: 'hit-pct' }, formatPercent(hit.pct, 'data', 1))),
          h('span', { class: 'ctx', dir: 'auto' }, hit.before, h('mark', null, hit.match), hit.after)));
        return docs.length > 1 && hits[i - 1]?.bookId !== hit.bookId ? [h('div', { class: 'toc-book', dir: 'auto' }, docs.find((d) => d.book.id === hit.bookId)?.book.title), li] : [li];
      }, { el: goOn, more: () => !!sought?.rest && !sought.running });
      body.append(goOn);
      /** The search as it stands, in this panel: going on, done, or come back to with the hit gone to marked. */
      const attach = (s: FlowSearch) => {
        let shown = -1;
        s.paint = () => {
          if (sought !== s || !count.isConnected || rows !== mine) return;
          const n = s.hits.length; goOn.disabled = s.running; if (s.rest) goOn.textContent = t('searchGoOn', { x: s.rest.label });
          mine.set(n); if (s.at !== shown) { shown = s.at; mine.mark(shown); }
          count.textContent = !n ? t(s.running ? 'searching' : 'noResults') : (s.total > n ? t('resultsOf', { n, total: s.total }) : t('resultsCount', { n })) + (s.running ? '…' : '');
          if (!s.running) noteMissing();
        };
        s.paint();
      };
      const run = async (fresh = false) => {
        timer = undefined; mine.clear();
        const q = input.value.trim(); const id = ++runId; lastFlowQ = q;
        if (tooShort(q)) { if (sought) sought.off = true; sought = null; clearSearchMarks(); found.hide(); count.textContent = q ? t('searchTooShort') : ''; return; }
        if (!langMode) {
          // (The same words as before: what was found, unless the text has been laid out afresh since.)
          const s = sought; if (!fresh && s && s.q === q && !s.off && !s.hits.some((x, i) => i % 50 === 0 && (x.range.collapsed || !x.range.startContainer.isConnected))) { markFound(s); attach(s); return; }
          attach(searchFlow(q, undefined)); return;
        }
        if (sought) sought.off = true; sought = null; clearSearchMarks(); found.hide();
        count.textContent = t('searching');
        if (langMode) {
          const piece = (text: string, at: [number, number] | null, cls: string) => { if (!at) return h('span', { class: cls, dir: 'auto' }, text.length > 160 ? `${text.slice(0, 160)}…` : text); const [s0, e0] = at; return h('span', { class: cls, dir: 'auto' }, (s0 > 70 ? '…' : '') + text.slice(Math.max(0, s0 - 70), s0), h('mark', null, text.slice(s0, e0)), text.slice(e0, e0 + 90) + (e0 + 90 < text.length ? '…' : '')); };
          const prow = (hit: PairHit) => h('li', { class: 'hit pair-hit' }, h('button', { type: 'button', style: { flexDirection: 'column', alignItems: 'stretch' }, onclick: () => { if (window.innerWidth < 900) panel.dismiss(); goToPair(hit); } },
            h('span', { class: 'meta' }, h('bdi', null, hit.label), h('b', { class: 'hit-pct' }, formatPercent(hit.pct, 'data', 1))),
            piece(hit.orig, hit.inOrig, 'ctx orig'), hit.tr ? piece(hit.tr, hit.inTr, 'ctx trl') : h('span', { class: 'ctx trl none' }, t('searchNotTranslated'))));
          let m = 0; const hits2 = await searchPairs(q, langMode, (hs) => { if (id !== runId) return; m += hs.length; list.append(...hs.slice(0, Math.max(0, 300 - list.children.length)).map(prow)); count.textContent = `${t('resultsCount', { n: m })}…`; }, () => id === runId);
          if (id !== runId) return;
          count.textContent = hits2.length ? t('resultsCount', { n: hits2.length }) : t('noResults'); return;
        }
      };
      // (A novel from an extension, or a Shamela book, searches what is on the device: what is still on the site is said, and
      // fetched on a tap — then the search runs again over the whole book.)
      const missingNote = h('div', { class: 'search-missing', hidden: true });
      body.insertBefore(missingNote, list);
      const noteMissing = () => {
        const nv = docs.find((d) => (d.book.format === 'webnovel' || d.book.format === 'shamela') && d.render?.element.querySelector('.kr-chap.pending, .kr-page.pending'));
        if (!nv) { missingNote.hidden = true; return; }
        const left = nv.render!.element.querySelectorAll('.kr-chap.pending, .kr-page.pending').length, pages = nv.book.format === 'shamela';
        const go = h('button', { type: 'button', class: 'btn tonal small' }, icon('download'), t('searchFetchRest')) as HTMLButtonElement;
        go.addEventListener('click', async () => {
          go.disabled = true;
          try {
            const download = pages ? (await import('../sources/shamela')).downloadBook : (await import('../sources/ext/source')).downloadNovel;
            await download(nv.book, (d, tot) => { go.replaceChildren(icon('download'), `${localDigits(d)} / ${localDigits(tot)}`); }, () => reader.isConnected);
          } catch (e) { toast(String((e as Error)?.message ?? e), 'error'); }
          const fresh = await db.getBook(nv.book.id); if (fresh) nv.book = fresh;
          root.dispatchEvent(new Event('kr-rerender'));
          setTimeout(() => void run(true), 600);
        });
        missingNote.replaceChildren(h('span', { class: 'src' }, pages ? t('searchPagesLeft', { n: countPages(left) }) : t('searchChaptersLeft', { n: localDigits(left) })), go);
        missingNote.hidden = false;
      };
      input.addEventListener('input', () => { window.clearTimeout(timer); timer = window.setTimeout(() => void run(), 200); });
      enterSteps(input, { now: () => { if (timer === undefined) return false; window.clearTimeout(timer); void run(); return true; }, step: (by) => { if (window.innerWidth < 900) panel.close(); void step(by); } });
      if (initial) void run();
      // (Opened again with the last search in it: the caret after the words, so what is typed next follows them —
      // it stood before them, and new letters went in front.)
      setTimeout(() => { input.focus(); try { const n = input.value.length; input.setSelectionRange(n, n); } catch { /* a field that has no selection */ } }, 50);
    } }], undefined, { dock: true });
    void searchHighlight;
  }

  function showInfo(): void {
    const cur = currentLocator();
    const doc = cur?.doc ?? docs[0];
    const tr = trackers.get(doc);
    const words = doc.blocks.map(wordCount);
    const block = cur?.loc.block ?? 0;
    const toc = doc.render?.toc ?? [];
    const label = labelFor(doc, block);
    const idx = toc.findIndex((x) => x.label === label);
    // words left in the current chapter: until the next TOC anchor
    let wordsLeftInChapter: number | undefined;
    if (toc.length && idx >= 0 && toc[idx + 1]) {
      const nextEl = document.getElementById(toc[idx + 1].anchor);
      const nextBlock = nextEl ? firstBlockFrom(doc.blocks, nextEl) : -1;
      if (nextBlock > block) wordsLeftInChapter = words.slice(block, nextBlock).reduce((a, b) => a + b, 0);
    }
    const wordsLeftInBook = words.slice(block).reduce((a, b) => a + b, 0);
    showBookInfo({ book: doc.book, stats: tr?.current ?? { ms: 0, words: 0, days: {} }, speed: tr?.speed() ?? null, chapters: toc.length || undefined, currentChapter: label !== doc.book.title ? label : undefined, currentChapterIndex: idx >= 0 ? idx : undefined, pct: cur?.loc.pct ?? 0, wordsLeftInChapter, wordsLeftInBook });
  }

  /* ---------- gallery ---------- */
  function showGallery(startAt?: number): void {
    // Tapping a picture in the text opens just that picture; the grid is for the toolbar button.
    // (A novel from an extension: the pictures of the chapters on the device — the rest found by fetching them.)
    const nv = startAt === undefined ? docs.find((d) => d.book.format === 'webnovel' && d.render?.element.querySelector('.kr-chap.pending')) : undefined;
    const left = nv ? nv.render!.element.querySelectorAll('.kr-chap.pending').length : 0;
    const note = nv ? { text: t('galleryChaptersLeft', { n: localDigits(left) }), action: { label: t('galleryFetchRest'), run: async (say: (text: string) => void) => {
      const { downloadNovel } = await import('../sources/ext/source');
      await downloadNovel(nv.book, (d, tot) => say(t('fetchingChapters', { n: localDigits(d), total: localDigits(tot) })), () => reader.isConnected);
      const fresh = await db.getBook(nv.book.id); if (fresh) nv.book = fresh;
      close();
      root.dispatchEvent(new Event('kr-rerender'));
      setTimeout(() => showGallery(), 900);
    } } } : undefined;
    const close = openGallery(allImages, (anchor) => scrollToAnchor(anchor), { startAt, lightboxOnly: startAt !== undefined, note });
    onDispose(close);
  }

  /* ---------- options & more ---------- */
  function openOptions(): void {
    panel.open(t('visualOptions'), [{ id: 'options', label: t('visualOptions'), render: (body) => renderOptions(body) }]);
  }

  function toggleAutoScroll(): void {
    if (autoScrollRaf) { stopAutoScroll(); return; }
    let speed = getSettings().autoScrollSpeed;
    let last = performance.now();
    const step = (now: number) => {
      readerScroll({ by: (speed * (now - last)) / 1000 });
      last = now;
      if (scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2) { stopAutoScroll(); return; }
      autoScrollRaf = requestAnimationFrame(step);
    };
    autoScrollRaf = requestAnimationFrame(step);
    const range = h('input', { type: 'range', min: '10', max: '200', value: String(speed), 'aria-label': t('autoScrollSpeed'), oninput: () => { speed = Number(range.value); import('../settings').then((m) => m.updateSettings({ autoScrollSpeed: speed })); } }) as HTMLInputElement;
    autoHud = h('div', { class: 'autoscroll-hud' }, icon('scroll'), h('span', null, t('autoScroll')), range, iconButton('stop', t('close'), stopAutoScroll));
    root.append(autoHud); unplaceHud = keepAboveBars(autoHud);
  }
  function stopAutoScroll(): void { cancelAnimationFrame(autoScrollRaf); autoScrollRaf = 0; unplaceHud?.(); unplaceHud = null; autoHud?.remove(); autoHud = null; }
  onDispose(stopAutoScroll);

  // Read aloud with the Web Speech API (voices are the device's own, so this works offline where the OS provides them).
  /** Splits a long paragraph at sentence ends so each utterance stays short (long ones stall on Android). */
  function speechPieces(text: string): string[] {
    if (text.length <= 320) return [text];
    const parts = text.match(/[^.!?。！？؟\n]+[.!?。！？؟]*\s*/g) ?? [text];
    const out: string[] = []; let cur = '';
    for (const p of parts) { if (cur && cur.length + p.length > 320) { out.push(cur.trim()); cur = ''; } cur += p; }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }
  /** When the device cannot read a language: say so, and how to get a voice (or use the AI voice). */
  const noVoice = (lang: string, why: 'no-voice' | 'missing-data' | 'unavailable') => {
    stopSpeaking();
    if (why === 'missing-data') { toast(t('voiceDataMissing', { lang: languageName(lang) }), 'info', 7000); void installVoices(); return; }
    toast(why === 'unavailable' ? t('speechUnavailable') : t('noVoiceFor', { lang: languageName(lang) }), 'error', 8000);
  };
  function speak(chunks: string[], startBlock?: { doc: OpenDoc; index: number }): void {
    if (!ttsAvailable() && !(getSettings().speechEngine === 'ai' && aiTtsSupported() && aiReady()) && !(getSettings().speechEngine === 'kitten' && kittenReady())) { toast(t('speechUnavailable'), 'error', 6000); return; }
    stopSpeaking();
    speaking = true; refreshReadingKeys();
    keepAwake(true);
    let i = 0;
    // Where reading stops: the end of this chapter, or the end of the book.
    const scopeEnd = (() => {
      if (!startBlock || getSettings().speechScope === 'book') return Infinity;
      const u = units().find((x) => x.doc === startBlock.doc && (x.el === startBlock.doc.allBlocks[startBlock.index] || x.el.contains(startBlock.doc.allBlocks[startBlock.index])));
      if (!u) return Infinity;
      let end = startBlock.index; while (startBlock.doc.allBlocks[end + 1] && u.el.contains(startBlock.doc.allBlocks[end + 1])) end++;
      return end - startBlock.index;
    })();
    // (Android, the device's voice, reading on from a place in the book: the passages handed to the device in
    // batches, read in turn by the app itself — on with the screen off, under a media notification.)
    const eng0 = getSettings().speechEngine;
    const madeAudio = (eng0 === 'ai' && aiTtsSupported() && aiReady()) || (eng0 === 'kitten' && kittenReady());
    if (queueSpeech() && !chunks.length && startBlock && !madeAudio) { speakQueued(startBlock, scopeEnd); return; }
    const queue: string[] = [];
    const next = () => {
      if (!speaking) return;
      if (queue.length) { say(queue.shift()!); return; }
      let text = chunks[i];
      if (text === undefined && startBlock) {
        if (i > scopeEnd) { stopSpeaking(); toast(t('chapterReadDone')); return; }
        const block = startBlock.doc.allBlocks[startBlock.index + i];
        if (!block) { stopSpeaking(); return; }
        text = plainText(block).replace(/\s+/g, ' ').trim();
        if (!/[\p{L}\p{N}]/u.test(text)) { i++; next(); return; }
        revealElement(block);
        const sr = scroll.getBoundingClientRect();
        const r = block.getBoundingClientRect();
        if (r.bottom > sr.bottom || r.top < sr.top) readerScroll({ by: r.top - sr.top - 40 });
        block.classList.add('kr-flash'); setTimeout(() => block.classList.remove('kr-flash'), 1200);
      }
      if (text === undefined) { stopSpeaking(); return; }
      i++;
      if (!text) { next(); return; }
      const pieces = speechPieces(text);
      if (pieces.length > 1) { queue.push(...pieces.slice(1)); text = pieces[0]; }
      say(text);
    };
    const say = (text: string) => {
      // A voice that makes audio of a passage (the AI's, or KittenTTS on the device for English): fetched
      // (prefetched when possible), played, the next one made meanwhile.
      const eng = getSettings().speechEngine;
      const maker = eng === 'ai' && aiTtsSupported() && aiReady() ? aiSpeak : eng === 'kitten' && kittenReady() && kittenCanRead(text) ? (tx: string) => kittenSpeak(tx) : null;
      if (maker) {
        const play = async () => {
          try {
            const blob = aiQueue.get(text) ?? await maker(text);
            aiQueue.delete(text);
            if (!speaking) return;
            const nextText = chunks[i] ?? (startBlock ? (startBlock.doc.allBlocks[startBlock.index + i]?.textContent ?? '').trim() : '');
            if (nextText && !aiQueue.has(nextText) && (eng !== 'kitten' || kittenCanRead(nextText))) maker(nextText).then((b) => aiQueue.set(nextText, b)).catch(() => undefined);
            const url = URL.createObjectURL(blob);
            aiAudio = new Audio(url);
            aiAudio.playbackRate = getSettings().speechRate;
            aiAudio.onended = () => { URL.revokeObjectURL(url); aiAudio = null; next(); };
            aiAudio.onerror = () => { URL.revokeObjectURL(url); stopSpeaking(); };
            await aiAudio.play();
          } catch (err) { toast(String((err as Error).message ?? err), 'error', 4000); stopSpeaking(); }
        };
        void play();
        return;
      }
      // The device's voice for this passage's language (each passage in its own: an Arabic book's English
      // quotation is read in English).
      const lang = speechLangOf(text, startBlock?.doc.book.language);
      void speakPassage(text, lang, getSettings().speechRate, getSettings().speechVoice || undefined, () => { if (speaking) next(); }, () => stopSpeaking())
        .then((r) => { if (r !== 'ok' && speaking) noVoice(lang, r); });
    };
    next();
  }
  /** Reading on from a block through the device's own queue: a batch of passages now, more as it nears their
   *  end; the passage being read shown and marked as it starts (when the page is awake to see it). */
  function speakQueued(startBlock: { doc: OpenDoc; index: number }, scopeEnd: number): void {
    const doc = startBlock.doc;
    const last = scopeEnd === Infinity ? doc.allBlocks.length - 1 : Math.min(doc.allBlocks.length - 1, startBlock.index + scopeEnd);
    let nextIdx = startBlock.index;
    const batch = () => {
      const items: { id: string; text: string; lang: string }[] = []; let n = 0;
      while (nextIdx <= last && n < 120) {
        const idx = nextIdx++; const block = doc.allBlocks[idx]; if (!block) break;
        const text = plainText(block).replace(/\s+/g, ' ').trim();
        if (!/[\p{L}\p{N}]/u.test(text)) continue;
        speechPieces(text).forEach((p, k) => items.push({ id: `${idx}.${k}`, text: p, lang: speechLangOf(p, doc.book.language) }));
        n++;
      }
      return items;
    };
    const opts = () => ({ rate: getSettings().speechRate, preferred: getSettings().speechVoice || undefined, title: doc.book.title });
    const more = () => { const items = batch(); if (items.length) void speakQueue(items, { ...opts(), append: true }); return items.length; };
    let shown = -1;
    const on = {
      start: (id: string) => {
        if (!speaking) return;
        const bi = Number(id.split('.')[0]); const block = doc.allBlocks[bi];
        if (block && bi !== shown) {
          shown = bi;
          revealElement(block);
          const sr = scroll.getBoundingClientRect(); const r = block.getBoundingClientRect();
          if (r.bottom > sr.bottom || r.top < sr.top) readerScroll({ by: r.top - sr.top - 40 });
          block.classList.add('kr-flash'); setTimeout(() => block.classList.remove('kr-flash'), 1200);
        }
        // (Topped up well before the end: a page asleep cannot hand the next batch over in time.)
        if (bi >= nextIdx - 40 && nextIdx <= last) more();
      },
      end: () => { if (!speaking) return; if (nextIdx > last || !more()) { stopSpeaking(); if (scopeEnd !== Infinity) toast(t('chapterReadDone')); } },
      stopped: () => { speaking = false; keepAwake(getSettings().keepAwake); refreshReadingKeys(); },
    };
    const first = batch();
    if (!first.length) { stopSpeaking(); return; }
    void speakQueue(first, { ...opts(), on }).then((r) => { if (r !== 'ok' && speaking) noVoice(first[0].lang, 'unavailable'); });
  }
  function stopSpeaking(): void { speaking = false; keepAwake(getSettings().keepAwake); stopSpeech(); if (aiAudio) { aiAudio.pause(); aiAudio = null; } refreshReadingKeys(); }
  onDispose(stopSpeaking);

  // Sleep timer: stops read-aloud and auto-scroll after N minutes.
  function sleepTimerSheet(): void {
    if (sleepTimer) { window.clearTimeout(sleepTimer); sleepTimer = 0; toast(t('sleepTimerOff')); return; }
    const sh = openSheet(t('sleepTimer'), t('close'));
    sh.body.style.fontFamily = 'var(--font-ui)';
    sh.body.append(h('div', { class: 'segmented' }, ...[15, 30, 45, 60].map((m) => h('button', { type: 'button', onclick: () => {
      sh.close();
      sleepTimer = window.setTimeout(() => { sleepTimer = 0; stopSpeaking(); if (autoScrollRaf) stopAutoScroll(); toast(t('sleepTimerDone')); }, m * 60000);
      toast(t('sleepTimerSet', { n: countMinutes(m) }));
    } }, t('minutes', { n: m })))));
  }
  onDispose(() => { if (sleepTimer) window.clearTimeout(sleepTimer); });

  function openMore(): void {
    panel.open(t('more'), [{ id: 'more', label: t('more'), render: (body) => {
      // (What the reader placed in «More», and what the bars had no room for; «Customise buttons» always last.)
      body.append(moreList('flow', bars.moreIds(), actions, () => panel.close(), () => buttonSheet('flow')));
      if (fits('computer')) body.append(h('p', { class: 'shortcuts-hint' }, icon('keyboard'), ' ', t('shortcutsBody')));
    } }]);
  }

  /* ---------- keyboard ---------- */
  /** A screen on, or back (Space and Shift+Space, PageDown, the computer's arrows): at a chapter's end, the next one. */
  function turnPage(back: boolean): void {
    const page = scroll.clientHeight * 0.9;
    // (Both chapter modes: a page-turn key — or a volume button, src/readkeys.ts — at a chapter's very end goes on to the
    // next, as a swipe does; only scrolling past the end is the "scroll into the next chapter" mode's own.)
    if (chapterMode()) { const k = currentUnitIndex(); if (!back && scroll.scrollTop + scroll.clientHeight >= scroll.scrollHeight - 2 && units()[k + 1]) { readerTurn(k + 1); return; } if (back && scroll.scrollTop <= 1 && units()[k - 1]) { readerTurn(k - 1, true); return; } }
    readerScroll({ by: back ? -page : page, smooth: true });
  }
  // Back's steps in the book (src/ui/backstack.ts), before leaving it — the same from the arrow, the phone's Back, Esc:
  // the full screen left (the window's or the document's — not the bars hidden by a tap, which is reading, not a layer),
  // auto-scroll stopped, reading aloud stopped, the words selected let go.
  onDispose(onBack(() => {
    if (isFullscreen()) { void leaveFullscreen(root); return true; }
    if (autoScrollRaf) { stopAutoScroll(); return true; }
    if (speaking) { stopSpeaking(); return true; }
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed && sel.anchorNode && root.contains(sel.anchorNode)) { sel.removeAllRanges(); document.querySelectorAll('.sel-toolbar').forEach((x) => x.remove()); return true; }
    return false;
  }));
  const onKey = (e: KeyboardEvent) => {
    // (Esc is Back — src/ui/backstack.ts —: the reader’s own steps above.)
    if (e.key === 'Escape') return;
    if (document.querySelector('.sheet')) return;   // (Keys pressed in a sheet, or in a menu, are not the page's behind it.)
    if ((e.target as HTMLElement).matches('input, textarea, select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowLeft': { if (!chapterMode()) return; const rtl = docs.find((d) => !d.wrapper.hidden)?.render?.rtl ?? false; const fwd = (e.key === 'ArrowRight') !== rtl; const k = currentUnitIndex(); readerTurn(fwd ? k + 1 : k - 1, !fwd); break; }
      case 'j': case 'ArrowDown': readerScroll({ by: 80 }); break;
      case 'k': case 'ArrowUp': readerScroll({ by: -80 }); break;
      case ' ': case 'PageDown': { e.preventDefault(); turnPage(e.shiftKey); break; }
      case 'PageUp': { e.preventDefault(); turnPage(true); break; }
      case 'Home': readerScroll({ top: 0 }); break;
      case 'End': readerScroll({ top: scroll.scrollHeight }); break;
      case '/': e.preventDefault(); openSearch(); break;
      case '+': case '=': updateSettings({ fontSize: Math.min(40, getSettings().fontSize + 1) }); break;
      case '-': case '_': updateSettings({ fontSize: Math.max(12, getSettings().fontSize - 1) }); break;
      case '0': updateSettings({ fontSize: 19 }); break;
      case 'b': void addBookmark(); break;
      case 'g': showGallery(); break;
      case 'v': openOptions(); break;
      case 'c': openContents('toc'); break;
      case 'f': void toggleFullscreen(root); break;
      case 'a': toggleAutoScroll(); break;
      case '[': case ']': {
        const cur = currentLocator();
        if (!cur) break;
        const i = docs.indexOf(cur.doc) + (e.key === ']' ? 1 : -1);
        if (docs[i]) scrollToAnchor(docs[i].wrapper.id, false);
        break;
      }
      default: return;
    }
  };
  window.addEventListener('keydown', onKey);
  onDispose(() => window.removeEventListener('keydown', onKey));
  scroll.focus({ preventScroll: true });
  setUp();
}

/* ------------------------------------------------------------------ */
/* PDF reader                                                          */
/* ------------------------------------------------------------------ */

/** Toggle the favourite mark on a book (the reserved ★ tag). */
export async function toggleFavorite(book: Book): Promise<boolean> {
  const has = (book.tags ?? []).includes(FAV_TAG);
  const tags = has ? (book.tags ?? []).filter((x) => x !== FAV_TAG) : [...(book.tags ?? []), FAV_TAG];
  await db.updateBook(book.id, (b) => { if (tags.length) b.tags = tags; else delete b.tags; b.tagsAt = Date.now(); });
  if (tags.length) book.tags = tags; else delete book.tags;
  scheduleSync();
  toast(has ? t('removedFromFavorites') : t('addedToFavorites'));
  return !has;
}


function snapName(title: string): string {
  const d = new Date(); const p = (n: number) => String(n).padStart(2, '0');
  return `${title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40)} ${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}.png`;
}

async function mountPdf(root: HTMLElement, book: Book, onDispose: (fn: () => void) => void, gone: () => boolean = () => false, op?: DiagOpen): Promise<void> {
  const file = await db.getFile(book.id);
  if (gone()) return;
  if (!file) { op?.failed('file missing'); diagLeaveIntent('missing'); navigate('/', true); void import('../relink').then((m) => m.missingFile(book)); return; }
  const reader = h('div', { class: 'reader' });
  applySettings(reader);
  const syncChrome = () => { if (!reader.isConnected) { requestAnimationFrame(syncChrome); return; } const cs = getComputedStyle(reader); root.style.setProperty('--chrome-bg', cs.backgroundColor); root.style.setProperty('--chrome-fg', cs.color); document.querySelector('meta[name="theme-color"]')?.setAttribute('content', cs.backgroundColor); document.body.style.background = cs.backgroundColor; };
  onDispose(() => { document.body.style.background = ''; applyChrome(); });
  const title = h('div', { class: 'title', dir: 'auto' }, book.title, h('small', null, book.author ?? ''));
  const panel = new SidePanel(root);
  const pageInput = h('input', { type: 'number', min: '1', 'aria-label': t('goToPage') }) as HTMLInputElement;
  const slider = h('input', { type: 'range', min: '1', value: '1', 'aria-label': t('page') }) as HTMLInputElement;
  const count = h('span', { class: 'pcount' });
  let viewer: PdfViewer;
  let ink: import('../ui/ink').Ink | null = null;
  let strip: import('../ui/pagestrip').PageStrip | null = null;

  // The page bar: the page's place (arrows, slider, count) and the tools (go to, zoom, fit) — two rows when
  // the screen is upright, one when it is wide, or down one side, as set.
  // "By orientation": down the side when the screen is upright, in one row when it is wide.
  const portrait = matchMedia('(orientation: portrait)');
  const barLayout = () => { const l = getSettings().pdfBar; return l === 'auto' ? (portrait.matches ? 'side' : 'row') : l; };
  const goForm = () => h('form', { style: { display: 'flex', gap: '6px', alignItems: 'center' }, onsubmit: (e: Event) => { e.preventDefault(); const n = Number(pageInput.value); if (n) viewer.goTo(n); pageInput.blur(); } }, pageInput, h('button', { class: 'btn small', type: 'submit' }, t('go')));
  const barNav = h('div', { class: 'pdf-bar-nav' },
    iconButton('chevronLeft', t('previousPage'), () => viewer.goTo(viewer.current - 1)),
    slider,
    iconButton('chevronRight', t('nextPage'), () => viewer.goTo(viewer.current + 1)),
    count);
  // (Its tools are the buttons the reader placed on it — src/readbuttons.ts, drawn by mountBars below.)
  const barTools = h('div', { class: 'pdf-bar-tools' });
  const bar = h('div', { class: 'pdf-bar', dataset: { layout: barLayout() } }, barNav, barTools);
  const relayout = () => { const s = getSettings(); bar.dataset.layout = barLayout(); bar.dataset.side = s.pdfBarSide; bar.dataset.row = s.pdfBarRow; bar.dataset.look = s.pdfBarLook === 'docked' ? 'docked' : 'pill'; };
  relayout();
  onDispose(onSettingsChange(relayout)); portrait.addEventListener('change', relayout); onDispose(() => portrait.removeEventListener('change', relayout));
  const backBtn = iconButton('back', t('back'), arrowBack(() => leaveBook(book, false)));
  const moreBtn = iconButton('more', t('more'), () => openMore());
  const topbar = h('header', { class: 'topbar' }, backBtn, title, moreBtn);
  // Every action of a PDF (src/readbuttons.ts PDF_ACTIONS), wherever the reader has put it — or nowhere (its key still
  // does it: onKey).
  const goToPage = async () => {
    if (pageInput.isConnected && pageInput.getClientRects().length && !bar.hidden) { pageInput.focus(); return; }
    const v = await askText({ title: t('goToPage'), label: t('page'), ok: t('go'), cancel: t('cancel'), numeric: true, value: String(viewer.current) });
    const n = Number(String(v ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))); if (n) viewer.goTo(n);
  };
  const actions: Record<string, ActionRun> = {
    pageNav: { run: () => undefined },
    search: { run: () => openSearch() },
    toc: { run: () => openContents('toc') },
    grid: { run: () => showPagesGrid() },
    goToPage: { run: () => void goToPage(), bar: goForm },
    zoomOut: { run: () => viewer.zoom(-0.15) },
    zoomIn: { run: () => viewer.zoom(0.15) },
    fitWidth: { run: () => viewer.fitToWidth() },
    ink: { run: () => ink?.setOn(!ink.on) },
    pageStrip: { run: () => strip?.toggle() },
    info: { run: () => showInfo() },
    exportNotes: { run: () => void exportNotes(book) },
    exportAnki: { run: () => void exportNotesAnki(book) },
    shareFile: { run: () => void shareBooks([book.id]) },
    convertFile: { run: () => void import('../ui/convert').then((m) => m.convertSheet(book)) },
    savePageImage: { run: () => void savePage(false) },
    sharePage: { run: () => void savePage(true) },
    copyPageImage: { run: () => void savePage('copy') },
    cutPagePart: { run: () => void import('../ui/pdfsnap').then((m) => m.cutPagePart(viewer, book, snapName(book.title))) },
    savePagesRange: { run: () => savePagesSheet() },
    exportWithInk: { run: () => void exportWithInk(), available: () => (book.ink ?? []).length > 0 },
    print: { run: () => void printBook() },
    openWithApp: { run: () => void openWithApp(), available: () => fits('android') },
    toolExtract: { run: () => void import('../ui/pdftools').then((m) => m.extractFromBook(book)) },
    pdfTools: { run: () => void import('../ui/pdftools').then(async (m) => m.pdfToolsSheet(await db.allBooks(), book)) },
    bookmark: { run: () => void addBookmark() },
    noteOnPage: { run: () => placeNote() },
    highlights: { run: () => openContents('notes') },
    crop: { run: () => updateSettings({ pdfAutoCrop: !getSettings().pdfAutoCrop }), label: () => (getSettings().pdfAutoCrop ? t('cropMarginsOff') : t('cropMargins')) },
    readInOrder: { run: () => void import('../ui/queue').then((m) => m.queueSheet(getQueue().length ? getQueue() : [book.id], { onChange: () => void findNextPdf() })) },
    favorite: { run: () => void toggleFavorite(book), label: () => (book.tags?.includes(FAV_TAG) ? t('unfavorite') : t('favorite')), icon: () => (book.tags?.includes(FAV_TAG) ? 'heartFill' : 'heart') },
    type: { run: () => openPdfOptions() },
    readingBar: { run: () => updateSettings({ showStatusLine: !getSettings().showStatusLine }), label: () => (getSettings().showStatusLine ? t('hideReadingBar') : t('showReadingBar')) },
    dayNight: { run: () => { const st = getSettings(); const night = st.nightTheme && st.theme === st.nightTheme; updateSettings(night ? { theme: (st.dayTheme as typeof st.theme) || 'light', nightSchedule: false } : { dayTheme: st.theme, theme: st.nightTheme || 'dark', nightSchedule: false }); } },
    fullscreen: { run: () => { void toggleFullscreen(root); } },
    bookmarks: { run: () => openContents('bookmarks') },
  };
  const bars = mountBars({ kind: 'pdf', root, topbar, back: backBtn, title, toolbar: barTools, toolbarBox: bar, keepRoom: () => (bar.dataset.layout === 'row' ? [barNav] : []), more: moreBtn, actions,
    onNav: (on) => { barNav.hidden = on ? false : true; },
    after: ({ toolbarEmpty }) => { barTools.hidden = toolbarEmpty; bar.hidden = toolbarEmpty && barNav.hidden; } });
  bars.render();
  { const redo = () => bars.render(); onDispose(onSettingsChange(redo)); portrait.addEventListener('change', redo); onDispose(() => portrait.removeEventListener('change', redo)); }
  onDispose(() => bars.dispose());
  const syncComfort = () => {
    const st = getComputedStyle(reader); const warm = st.getPropertyValue('--r-warmth').trim(), dim = st.getPropertyValue('--r-dim-overlay').trim();
    root.style.setProperty('--r-warmth', warm); root.style.setProperty('--r-dim-overlay', dim);
    const el = root.querySelector<HTMLElement>('.reader-comfort'); if (el) { el.hidden = !(Number(warm) > 0 || Number(dim) > 0); el.dataset.warm = Number(warm) > 0 ? '1' : '0'; }
  };
  queueMicrotask(syncComfort);
  // The reading bar (src/ui/readbar.ts): a PDF's pages are its own — the page in the book, and in its chapter where
  // the PDF has an outline (the chapters are its top entries).
  const readBar = createReadBar(root, onDispose);
  root.classList.add('pdf-reader');
  let parts: { page: number; label: string }[] = [];
  const paintBar = () => {
    const page = viewer?.current ?? 0, total = viewer?.total ?? 0; if (!total) return;
    const v: import('../ui/readbar').BarValues = { title: book.title, bookPage: page, bookPages: total, bookPct: Math.round((page / total) * 100) };
    let i = -1; for (let k = 0; k < parts.length && parts[k].page <= page; k++) i = k;
    const start = i >= 0 ? parts[i].page : 1, end = i >= 0 ? (parts[i + 1]?.page ?? total + 1) - 1 : total;
    v.chapter = i >= 0 ? parts[i].label : ''; v.page = page - start + 1; v.pages = Math.max(v.page, end - start + 1);
    v.chapterPct = v.pages > 1 ? Math.round(((v.page - 1) / (v.pages - 1)) * 100) : 100;
    readBar.set(v);
  };
  root.append(topbar, reader, bar, readBar.el, h('div', { class: 'reader-comfort', 'aria-hidden': 'true' }), h('div', { class: 'center', id: 'kr-loading' }, h('div', { class: 'spinner' }), t('loading')));
  syncChrome();
  // The pages end above the page bar lying at the foot, and begin below one at the top (its room measured: --pb-room —
  // reader.css [data-pb]); a docked bar down a side keeps them clear of it always, shown or hidden, so they are not
  // fitted again when the chrome hides. (A floating bar down a side — a phone's — stays over the pages' edge.)
  {
    const room = () => {
      const lay = bar.dataset.layout, look = bar.dataset.look === 'docked' ? 'docked' : 'pill';
      const at = bar.hidden ? 'none' : lay === 'side' ? (look === 'docked' ? 'side' : 'none') : bar.dataset.row === 'top' ? 'top' : 'bottom';
      if (root.dataset.pb !== at) root.dataset.pb = at;
      if (root.dataset.pblook !== look) root.dataset.pblook = look;
      const side = bar.dataset.side ?? 'right'; if (root.dataset.pbside !== side) root.dataset.pbside = side;
      if (at === 'none' || root.classList.contains('immersive')) return;
      // (Where the bar stands, its slide in and out aside — a fixed element's offsets do not count its transform.)
      const parent = bar.offsetParent as HTMLElement | null; const pr = parent?.getBoundingClientRect(); const rr = root.getBoundingClientRect();
      const top = bar.offsetTop + (pr ? pr.top + (parent?.clientTop ?? 0) : 0), hgt = bar.offsetHeight, wid = bar.offsetWidth;
      if (!hgt || !wid) return;
      const px = at === 'bottom' ? rr.bottom - top + (look === 'docked' ? 0 : 8) : at === 'top' ? top - rr.top + hgt + (look === 'docked' ? 4 : 8) : wid;
      const v = `${Math.max(0, Math.round(px))}px`; if (root.style.getPropertyValue('--pb-room') !== v) root.style.setProperty('--pb-room', v);
    };
    const obs = new ResizeObserver(() => room()); obs.observe(bar); obs.observe(root);
    const mo = new MutationObserver(() => room()); mo.observe(bar, { attributes: true, attributeFilter: ['hidden', 'data-layout', 'data-row', 'data-look', 'data-side'] });
    mo.observe(root, { attributes: true, attributeFilter: ['class'] });
    onDispose(() => { obs.disconnect(); mo.disconnect(); });
    room();
  }

  const openPdfOptions = () => panel.open(t('visualOptions'), [{ id: 'o', label: t('visualOptions'), render: (b) => renderOptions(b, { pdf: true }) }]);
  let saveTimer: number | undefined;
  let placed = false; // the saved place put back (until then, the page shown is not one to save)
  /** The place saved now (left, hidden, or a moment after a page turn). */
  const savePlace = (sync = true) => {
    window.clearTimeout(saveTimer); saveTimer = undefined;
    if (!placed || !viewer.total) return;
    const loc: Locator = { bookId: book.id, page: viewer.current, offset: viewer.currentOffset(), pct: viewer.total ? viewer.current / viewer.total : 0 };
    book.progress = loc; void db.updateBook(book.id, (b) => { b.progress = loc; b.progressAt = stampAfter(b.progressAt); });
    if (sync) scheduleSync();
  };
  let pageFonts: (() => void) | undefined;
  viewer = new PdfViewer({
    container: reader,
    invert: getSettings().pdfInvert,
    crop: { enabled: () => getSettings().pdfAutoCrop, get: () => db.getMeta<unknown>(`crop:${book.id}`).then((v) => v ?? null), set: (store) => db.setMeta(`crop:${book.id}`, store) },
    onPageRender: (n) => { op?.shown(); renderHighlights(n); ink?.render(n); strip?.sync(); pageFonts?.(); },
    onPageChange: (page, total) => {
      slider.max = String(total); slider.value = String(page); pageInput.max = String(total); pageInput.placeholder = String(page);
      count.textContent = t('pageOf', { n: page, total });
      paintBar();
      offerNextPdf(page >= total && total > 1);
      window.clearTimeout(saveTimer);
      // (Not before the place has been put back: the first page shown while the book opens is not a place read.)
      if (placed) saveTimer = window.setTimeout(() => savePlace(), 600);
    },
  });
  slider.addEventListener('input', () => viewer.goTo(Number(slider.value)));
  let nextVolPdf: Book | null = null; let queuedPdf = false; const nextPillPdf = nextVolumePill(root); onDispose(nextPillPdf.hide);
  const findNextPdf = () => nextQueued(book.id).then(async (q) => { if (q) { nextVolPdf = q; queuedPdf = true; return; } queuedPdf = false; nextVolPdf = nextVolume(book, await db.allBooks()); }).catch(() => undefined);
  void findNextPdf();
  function offerNextPdf(atEnd: boolean): void {
    if (!nextVolPdf || !atEnd) { nextPillPdf.hide(); return; }
    const next = nextVolPdf;
    nextPillPdf.show(`${queuedPdf ? t('nextInOrder') : t('nextVolume')}: ${next.title}`, () => goNextVolume(book.id, next.id));
  }
  onDispose(overscrollNext(viewer.scroll, () => (queuedPdf && nextVolPdf ? nextVolPdf.id : null), (id) => goNextVolume(book.id, id)));
  const back = jumpBack(root, (loc) => { const l = loc as { page: number; offset: number }; viewer.goTo(l.page, l.offset); }, () => ({ page: viewer.current, offset: viewer.currentOffset() }), viewer.scroll);
  onDispose(back.dispose);
  viewer.pinchZoom = getSettings().pdfPinchZoom;
  (window as unknown as { __krPdfViewer?: unknown }).__krPdfViewer = viewer; // (for tests)
  viewer.root.dataset.pagenums = String(getSettings().pdfPageNumbers);
  onDispose(onSettingsChange((st) => { viewer.pinchZoom = st.pdfPinchZoom; viewer.root.dataset.pagenums = String(st.pdfPageNumbers); viewer.setCrop(st.pdfAutoCrop); }));
  op?.size('bytes', file.size);
  await viewer.load(file, book.id, book.source?.uri);
  // (Not kept by the tests' handle either: a closed PDF's pages and its document stayed in memory until the next one.)
  const endViewer = () => { viewer.destroy(); const w = window as unknown as { __krPdfViewer?: unknown }; if (w.__krPdfViewer === viewer) delete w.__krPdfViewer; };
  if (gone()) { endViewer(); return; }
  op?.size('pages', viewer.total);
  // (The fonts the file names and does not hold: a matching one of the reader's own put in, or looked for when that is on.)
  onDispose(setOpenBook({ kind: 'pdf', books: [book], root: reader, viewer, file: () => Promise.resolve(file) }));
  window.setTimeout(() => { if (!gone() && (fontsSync().length || looksByItself())) void import('../fontfind/missing').then((m) => { pageFonts = m.pageDrawn; return m.atOpening(); }).catch(() => undefined); }, 1500);
  // (The outline read once for the bar: its top entries with a page, in page order — all entries when it has one top.
  // With none, the contents made from the headings, once the reader has asked for them.)
  const barParts = (o: TocItem[]) => {
    const withPage = o.filter((x) => x.page && x.page > 0); const top = withPage.filter((x) => x.depth === 0);
    parts = (top.length > 1 ? top : withPage).map((x) => ({ page: x.page!, label: x.label })).sort((a, b) => a.page - b.page);
    paintBar();
  };
  void viewer.outline().then(async (o) => barParts(o.length ? o : await storedHeadings(book) ?? [])).catch(() => undefined);
  root.querySelector('#kr-loading')?.remove();
  void touchBook(book.id);
  const jump = takeJump();
  if (jump?.kind === 'bm') { const bm = book.bookmarks.find((x) => x.id === jump.id); if (bm) viewer.goTo(bm.locator.page ?? 1, bm.locator.offset ?? 0); }
  else if (jump?.kind === 'pin') { const pin = (book.pins ?? []).find((x) => x.id === jump.id); if (pin) viewer.goTo(pin.page, Math.max(0, pin.y - 0.1)); }
  else if (jump?.kind === 'hl') { const hl = (book.pdfHighlights ?? []).find((x) => x.id === jump.id); if (hl) viewer.goTo(hl.page, Math.max(0, (hl.rects[0]?.[1] ?? 0) - 0.1)); }
  else if (book.progress?.page) viewer.goTo(book.progress.page, book.progress.offset ?? 0);
  placed = true; op?.placed();
  // Opened from a search across books: at the found page, the words marked.
  { const sj = takeSearchJump(book.id); if (sj) void viewer.highlightOnPage(sj.unit + 1, '', sj).then((there) => { if (gone()) return; if (there) hitsRound(sj); else toast(t('searchPlaceGone'), 'info', 5000); }); }
  // (Left within a moment of a page turn or a scroll: the place saved as it is left, while the pages are still there.)
  onDispose(() => savePlace());
  onDispose(endViewer);
  // The pages' text, read once and kept (from an earlier reading, or now, in idle moments), for quick searching.
  // (Read on from where an earlier opening got to, the pages read kept as it goes: a long PDF left before the end was
  // read from its first page again at every opening, and never finished.)
  setTimeout(() => void storedPages(book).then(async (stored) => {
    if (stored) { viewer.seedTexts(stored); return; }
    const from = await partialPages(book);
    if (gone()) return;
    void viewer.readAllWhenIdle((all) => void storePages(book, all), { from, save: (texts) => void storePartialPages(book, texts) });
  }), 3000);
  onDispose(onSettingsChange((s) => { applySettings(reader, s); syncChrome(); syncComfort(); viewer.setInvert(s.pdfInvert); }));
  // "Speak" (selected words): the device's voice, or KittenTTS's audio — held, so a new "Speak" or the book closed
  // stops it (it went on talking in the library).
  let pdfAudio: HTMLAudioElement | null = null; let speechTurn = 0;
  // (While the device's voice reads the words: the volume keys keep to the volume — src/readkeys.ts.)
  let pdfVoice = false;
  const voiceDone = (turn: number) => { if (turn === speechTurn) { pdfVoice = false; refreshReadingKeys(); } };
  function stopPdfSpeech(): void {
    speechTurn++; stopSpeech();
    if (pdfAudio) { pdfAudio.pause(); URL.revokeObjectURL(pdfAudio.src); pdfAudio = null; }
    pdfVoice = false; refreshReadingKeys();
  }
  onDispose(stopPdfSpeech);
  /** Words as a picture. A PDF has its own: the page itself cut out, or the words read as running text — see pdfsnap. */
  const textImage = (text: string, range = document.createRange()): void => void import('../ui/pdfsnap').then((m) => m.pdfSnapshot(viewer, range, book, snapName(book.title), getSettings().snapWatermark ? t('appName') : '', text)).catch((err) => toast(String((err as Error).message ?? err), 'error'));
  onDispose(attachPdfSelection(viewer));
  onDispose(attachSelectionToolbar(reader, {
    search: (text) => openSearch(text), searchBooks: (text) => searchMyBooks(text, book.id),
    highlight: (range, text, color) => addPdfHighlight(range, text, color),
    note: (range, text) => addPdfNote(range, text),
    speak: (text) => {
      stopPdfSpeech();
      const lang = speechLangOf(text, book.language);
      if (getSettings().speechEngine === 'kitten' && kittenReady() && kittenCanRead(text)) {
        const turn = speechTurn;
        void kittenSpeak(text.replace(/\s+/g, ' ').trim()).then((b) => {
          // (Stopped, spoken again or the book closed while the voice was being made: not played.)
          if (turn !== speechTurn) return;
          const url = URL.createObjectURL(b); const a = new Audio(url); pdfAudio = a;
          a.playbackRate = getSettings().speechRate;
          a.onended = () => { URL.revokeObjectURL(url); if (pdfAudio === a) pdfAudio = null; refreshReadingKeys(); };
          return a.play().then(() => refreshReadingKeys());
        }).catch((e) => { if (turn === speechTurn) toast(String((e as Error).message ?? e), 'error', 5000); });
        return;
      }
      const turn = speechTurn; pdfVoice = true; refreshReadingKeys();
      void speakPassage(text.replace(/\s+/g, ' ').trim(), lang, getSettings().speechRate, getSettings().speechVoice || undefined, () => voiceDone(turn), () => voiceDone(turn)).then((r) => {
        if (r !== 'ok') voiceDone(turn);
        if (r === 'missing-data') { toast(t('voiceDataMissing', { lang: languageName(lang) }), 'info', 7000); void installVoices(); }
        else if (r !== 'ok') toast(r === 'unavailable' ? t('speechUnavailable') : t('noVoiceFor', { lang: languageName(lang) }), 'error', 8000);
      });
    },
    textImage,
  }));
  void applyOrientation();
  onDispose(readingBars(root, getSettings().hideSystemBars));
  keepAwake(getSettings().keepAwake);
  onDispose(() => keepAwake(false));
  onDispose(attachEdgeBrightness(viewer.scroll));
  viewer.scroll.addEventListener('wheel', (e) => { if (!e.ctrlKey) return; e.preventDefault(); viewer.zoom(e.deltaY < 0 ? 0.1 : -0.1); }, { passive: false });
  // The phone's volume keys (Android, as set — src/readkeys.ts): the next or previous page, as PageDown and PageUp
  // turn it. (Pages run downwards: no sideways swipe here, so the screen's edges are left to the back gesture.)
  onDispose(readingKeys({ sideways: () => false, sounding: () => pdfVoice || (!!pdfAudio && !pdfAudio.paused), turn: (forward) => viewer.goTo(viewer.current + (forward ? 1 : -1)) }));

  // Reading statistics for PDFs: words per page counted as pages are reached.
  const tracker = new ReadingTracker(book, () => true);
  tracker.start();
  let lastPageTracked = viewer.current;
  const pageWordCache = new Map<number, number>();
  const trackPage = async () => {
    const n = viewer.current;
    if (n === lastPageTracked) return;
    let passed = 0;
    if (n > lastPageTracked && n - lastPageTracked < 6) for (let i = lastPageTracked; i < n; i++) { if (!pageWordCache.has(i)) pageWordCache.set(i, countWords(await viewer.pageText(i))); passed += pageWordCache.get(i)!; }
    lastPageTracked = n;
    tracker.advance(passed, n / viewer.total);
  };
  viewer.scroll.addEventListener('scroll', throttle(() => void trackPage(), 500), { passive: true });
  onDispose(() => void tracker.stop());
  const flushPdf = () => { void tracker.save(); savePlace(false); };
  const onHidePdf = () => { if (document.visibilityState === 'hidden') flushPdf(); };
  window.addEventListener('pagehide', flushPdf); document.addEventListener('visibilitychange', onHidePdf);
  onDispose(() => { window.removeEventListener('pagehide', flushPdf); document.removeEventListener('visibilitychange', onHidePdf); });

  /** Export several pages as PNGs (zipped when more than one), chosen by range or list. */
  function savePagesSheet(): void {
    const name = t('savePagesRange').replace(/\s*(…|\.\.\.)$/, '');   // (the menu's «…» says «asks first»: here nothing more is asked)
    const sheet = openSheet(name, t('close'));
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const input = h('input', { type: 'text', dir: 'ltr', placeholder: `1-5, 8, 12-${viewer.total}`, value: String(viewer.current), style: { width: '100%' } }) as HTMLInputElement;
    const parse = (): number[] => { const out = new Set<number>(); for (const part of input.value.split(/[,\s]+/).filter(Boolean)) { const m = /^(\d+)(?:-(\d+))?$/.exec(part.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))); if (!m) continue; const a = Math.max(1, Math.min(viewer.total, +m[1])), b = m[2] ? Math.max(1, Math.min(viewer.total, +m[2])) : a; for (let i = Math.min(a, b); i <= Math.max(a, b); i++) out.add(i); } return [...out].sort((x, y) => x - y); };
    const count = h('p', { class: 'src' });
    const refresh = () => { const n = parse().length; count.textContent = t('pagesSelected', { n }); go.disabled = !n; };
    input.addEventListener('input', refresh);
    const quick = (label: string, v: string) => h('button', { type: 'button', class: 'chip small', onclick: () => { input.value = v; refresh(); } }, h('span', { dir: /^\p{Nd}/u.test(label) ? 'ltr' : 'auto' }, label));
    const c = viewer.current;
    sheet.body.append(
      h('p', { class: 'src' }, t('savePagesBody')),
      h('div', { class: 'chip-row wrap', style: { marginBottom: '10px' } },
        quick(t('thisPage'), String(c)), ...[...new Set([4, 9].map((k) => Math.min(viewer.total, c + k)))].filter((to) => to > c).map((to) => quick(`${localDigits(c)}–${localDigits(to)}`, `${c}-${to}`)), quick(t('allPages'), `1-${viewer.total}`)),
      input, count);
    const bar = h('div', { class: 'progress-bar', hidden: true }, h('span'));
    sheet.body.append(bar);
    const go = h('button', { class: 'btn small primary', type: 'button', onclick: async () => {
      const pages = parse(); if (!pages.length) return;
      go.disabled = true; bar.hidden = false;
      try {
        const base = book.title.replace(/[\\/:*?"<>|]/g, ' ').trim().slice(0, 40);
        if (pages.length === 1) { const blob = await viewer.pageToBlob(pages[0]); await saveImage(blob, `${base} - p${pages[0]}.png`); }
        else {
          const JSZip = (await import('jszip')).default; const zip = new JSZip();
          for (let i = 0; i < pages.length; i++) { zip.file(`${base} - p${String(pages[i]).padStart(String(viewer.total).length, '0')}.png`, await viewer.pageToBlob(pages[i])); (bar.firstElementChild as HTMLElement).style.width = `${Math.round(((i + 1) / pages.length) * 100)}%`; }
          const blob = await zip.generateAsync({ type: 'blob', compression: 'STORE' });
          await shareFile(blob, `${base} - ${t('pagesFile', { n: pages.length })}.zip`, book.title);
        }
        sheet.close();
      } catch (err) { toast(String((err as Error).message ?? err), 'error'); go.disabled = false; }
    } }, icon('download'), name) as HTMLButtonElement;
    sheet.actions.append(go);
    refresh();
  }

  async function savePage(mode: boolean | 'copy'): Promise<void> {
    try {
      const blob = await viewer.pageToBlob(viewer.current);
      const name = `${book.title.slice(0, 40)} - p${viewer.current}.png`;
      if (mode === 'copy') { if (await copyImage(blob)) toast(t('copied')); }
      else if (mode) await shareFile(blob, name, book.title); else await saveImage(blob, name);
    } catch (err) { toast(String((err as Error).message ?? err), 'error'); }
  }

  function showPagesGrid(): void {
    const grid = h('div', { class: 'pages-grid' });
    const close = () => { overlay.remove(); window.removeEventListener('keydown', onKey); io.disconnect(); (viewer as { dropThumbs?(): void }).dropThumbs?.(); };
    // (Two fingers on the grid — a pinch — are not a tap on a page: the cell under them is not opened.)
    let multi = false; grid.addEventListener('touchstart', (e) => { if (e.touches.length > 1) multi = true; }, { passive: true }); grid.addEventListener('touchend', (e) => { if (!e.touches.length) setTimeout(() => { multi = false; }, 300); }, { passive: true });
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
    const overlay = h('div', { class: 'view', style: { position: 'fixed', inset: '0', zIndex: '45', background: 'var(--md-surface)' }, role: 'dialog' },
      h('header', { class: 'topbar' }, iconButton('back', t('back'), close), h('div', { class: 'title' }, t('pagesGrid'), h('small', null, t('pageOf', { n: viewer.current, total: viewer.total })))),
      h('div', { class: 'gallery-body' }, grid));
    const io = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const cell = en.target as HTMLElement; io.unobserve(cell);
        const n = Number(cell.dataset.page);
        void viewer.thumbnail(n).then((url) => { const img = cell.querySelector('img'); if (img) img.src = url; });
      }
    }, { root: overlay.querySelector('.gallery-body'), rootMargin: '200px 0px' });
    for (let n = 1; n <= viewer.total; n++) {
      // (The picture's place is a blank page until it is drawn — never a broken-picture mark.)
      const cell = h('button', { type: 'button', class: 'page-cell' + (n === viewer.current ? ' current' : ''), dataset: { page: String(n) }, onclick: () => { if (multi) return; back.remember(); viewer.goTo(n); close(); } }, h('img', { alt: '' }), h('span', null, localDigits(n)));
      grid.append(cell); io.observe(cell);
    }
    window.addEventListener('keydown', onKey);
    document.body.append(overlay);
    setTimeout(() => overlay.querySelector('.page-cell.current')?.scrollIntoView({ block: 'center' }), 50);
  }

  function showInfo(): void {
    showBookInfo({ book, stats: tracker.current, speed: tracker.speed(), pages: viewer.total, currentPage: viewer.current, pct: viewer.current / viewer.total });
  }
  reader.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest('a, button, input') || onLetters(e.target, e.clientX, e.clientY)) return; if (selecting()) return; const on = root.classList.toggle('immersive'); if (nativePlatform() === 'android' || nativePlatform() === 'ios') void setImmersive(on || getSettings().hideSystemBars); });

  let outline: TocItem[] | null = null;
  function openContents(tab: 'toc' | 'bookmarks' | 'notes') {
    panel.open(t('contents'), [
      { id: 'toc', label: t('contents'), render: async (body) => {
        if (!outline) {
          outline = await viewer.outline();
          if (!outline.length) {
            const wait = h('p', { class: 'center' }, t('loading')); body.append(wait);
            const kept = await storedHeadings(book); outline = kept ?? await viewer.headings(); wait.remove();
            if (gone()) return;
            if (!kept) void storeHeadings(book, outline);
            barParts(outline);
          }
        }
        if (!outline.length) { body.append(h('p', { class: 'center' }, t('noContents'))); return; }
        // (The entry being read: the last that starts at this page or before it, not only one that starts here.)
        const cur = outline.reduce((at, it, i) => (it.page && it.page <= viewer.current && it.page >= (outline![at]?.page ?? 0) ? i : at), -1);
        body.append(h('ul', { class: 'toc-list' }, ...outline.map((it, i) => h('li', { class: `depth-${Math.min(3, it.depth)}` }, h('button', { type: 'button', dir: 'auto', class: i === cur ? 'current' : '', onclick: () => { if (it.page) { back.remember(); viewer.goTo(it.page); } panel.dismiss(); } }, h('span', { style: { flex: '1' } }, it.label), it.page ? h('span', { class: 'meta' }, localDigits(it.page)) : null)))));
        findInContents(body);
        body.querySelector('.current')?.scrollIntoView({ block: 'center' });
      } },
      { id: 'bookmarks', label: t('bookmarks'), render: (body) => {
        const list = [...(book.bookmarks ?? [])].sort((a, b) => b.createdAt - a.createdAt);
        if (!list.length) { body.append(h('p', { class: 'center' }, t('noBookmarks'))); return; }
        body.append(h('ul', { class: 'plain-list' }, ...list.map((bm) => h('li', null,
          h('button', { type: 'button', style: { flex: '1', flexDirection: 'column', alignItems: 'stretch' }, onclick: () => { back.remember(); viewer.goTo(bm.locator.page ?? 1, bm.locator.offset ?? 0); panel.dismiss(); } }, h('span', null, bm.label), bm.excerpt ? h('span', { class: 'meta', dir: 'auto' }, bm.excerpt) : null),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { void markDeleted(bm.id); book.bookmarks = book.bookmarks.filter((x) => x.id !== bm.id); await db.updateBook(book.id, (b) => { b.bookmarks = book.bookmarks; }); panel.refresh(); offerPutBack(t('bookmarkDeleted'), book.id, 'bookmarks', bm, pdfNow, pdfAlive); } }, icon('trash'))))));
      } },
      { id: 'notes', label: t('notes'), render: (body) => {
        const pins = [...(book.pins ?? [])].sort((a, b) => a.createdAt - b.createdAt);
        const noted = [...(book.pdfHighlights ?? [])].filter((x) => x.note).sort((a, b) => a.createdAt - b.createdAt);
        if (!pins.length && !noted.length) { body.append(h('p', { class: 'center' }, t('noPdfNotes'))); return; }
        const list = h('ul', { class: 'plain-list' });
        pins.forEach((pin, i) => list.append(h('li', null,
          h('button', { type: 'button', style: { flex: '1', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }, onclick: () => { back.remember(); viewer.goTo(pin.page, Math.max(0, pin.y - 0.1)); panel.dismiss(); } },
            h('span', { style: { display: 'flex', gap: '8px', alignItems: 'baseline' } }, h('sup', { class: 'kr-note-badge static' }, localDigits(i + 1)), h('span', { class: 'meta' }, t('pageOf', { n: pin.page, total: viewer.total }))),
            h('span', { dir: 'auto' }, pin.note)),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { void markDeleted(pin.id); book.pins = (book.pins ?? []).filter((x) => x.id !== pin.id); await db.updateBook(book.id, (b) => { b.pins = book.pins; }); renderPins(); panel.refresh(); offerPutBack(t('pageNoteDeleted'), book.id, 'pins', pin, pdfNow, pdfAlive); } }, icon('trash')))));
        noted.forEach((hl, i) => list.append(h('li', null,
          h('button', { type: 'button', style: { flex: '1', flexDirection: 'column', alignItems: 'stretch', gap: '4px' }, onclick: () => { back.remember(); viewer.goTo(hl.page, Math.max(0, (hl.rects[0]?.[1] ?? 0) - 0.1)); panel.dismiss(); } },
            h('span', { style: { display: 'flex', gap: '8px', alignItems: 'baseline' } }, h('sup', { class: 'kr-note-badge static' }, localDigits(i + 1)), h('span', { class: 'meta' }, t('pageOf', { n: hl.page, total: viewer.total }))),
            h('span', { class: 'meta', dir: 'auto' }, hl.text.length > 120 ? hl.text.slice(0, 120) + '…' : hl.text),
            h('span', { dir: 'auto' }, hl.note!)),
          h('button', { type: 'button', class: 'del', 'aria-label': t('delete'), onclick: async () => { const was = hl.note; const at = stampAfter(hl.noteAt); await db.updateBook(book.id, (b) => { const x = (b.pdfHighlights ?? []).find((y) => y.id === hl.id); if (x) { x.note = undefined; x.noteAt = at; } }); const local = (book.pdfHighlights ?? []).find((y) => y.id === hl.id); if (local) { local.note = undefined; local.noteAt = at; } scheduleSync(); renderHighlights(hl.page); panel.refresh(); if (was) offerNoteBack(t('noteDeleted'), book.id, 'pdfHighlights', hl.id, was, pdfNow, pdfAlive); } }, icon('trash')))));
        body.append(list);
      } },
    ], tab, { dock: true });
  }

  /* ---------- PDF text highlights ---------- */
  type PageRects = { page: number; rects: [number, number, number, number][] };

  /** The lines of a selection on each page it is on, a hair lower than they are painted while picked: the marks of two
   *  lines one under the other would darken where they meet. */
  function selectionRects(range: Range): PageRects[] {
    const f = (v: number) => Number(Math.min(1, Math.max(0, v)).toFixed(4));
    return pickedLines(range, 0.05).map(({ layer, lines }) => ({ page: Number(layer.closest<HTMLElement>('.pdf-page')?.dataset.page), rects: lines.map(([x, y, w, h2]): PageRects['rects'][number] => [f(x), f(y), f(w), f(h2)]) })).filter((g) => g.page && g.rects.length);
  }

  async function persistHighlights(): Promise<void> {
    await db.updateBook(book.id, (b) => { b.pdfHighlights = book.pdfHighlights; });
  }

  function createHighlights(groups: PageRects[], text: string, color: HighlightColor, note?: string): void {
    const at = Date.now();
    const added: PdfHighlight[] = groups.map((g, i) => ({ id: uid(), page: g.page, rects: g.rects, text, color, note: i === 0 ? note : undefined, noteAt: note && i === 0 ? at : undefined, createdAt: at + i }));
    book.pdfHighlights = [...(book.pdfHighlights ?? []), ...added];
    void persistHighlights(); scheduleSync();
    updateSettings({ highlightColor: color });
    renderHighlights(); panel.refresh();
  }

  function addPdfHighlight(range: Range, text: string, color: HighlightColor): void {
    const groups = selectionRects(range);
    if (!groups.length) { toast(t('fmtPdf')); return; }
    createHighlights(groups, text, color);
    toast(t('highlight'));
  }

  function addPdfNote(range: Range, text: string): void {
    const groups = selectionRects(range);
    if (!groups.length) { toast(t('fmtPdf')); return; }
    const sheet = openSheet(t('addNote'), t('close')); sheet.body.classList.add('reads'); sheet.el.classList.add('hl-sheet');
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const ta = h('textarea', { placeholder: t('notePlaceholder'), rows: '4', style: { width: '100%' }, dir: 'auto' }) as HTMLTextAreaElement;
    sheet.body.append(h('p', { class: 'src', dir: 'auto' }, text.length > 160 ? text.slice(0, 160) + '…' : text), ta);
    sheet.actions.append(h('button', { class: 'btn primary small', onclick: () => { createHighlights(groups, text, getSettings().highlightColor, ta.value.trim() || undefined); sheet.close(); toast(t('noteSaved')); } }, icon('check'), t('done')));
    setTimeout(() => ta.focus(), 100);
  }

  function renderHighlights(page?: number): void {
    const pages = page ? [page] : [...new Set((book.pdfHighlights ?? []).map((x) => x.page))];
    for (const n of pages) {
      const el = viewer.pageElement(n);
      if (!el) continue;
      el.querySelector('.pdf-hl-layer')?.remove();
      const list = (book.pdfHighlights ?? []).filter((x) => x.page === n);
      if (!list.length) continue;
      el.append(h('div', { class: 'pdf-hl-layer' }, ...list.flatMap((hl) => hl.rects.map(([x, y, w, hgt]) =>
        h('div', { class: 'pdf-hl', dataset: { color: hl.color }, title: hl.note ?? '', style: { left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${hgt * 100}%` } })))));
    }
  }

  function pdfHighlightSheet(hl: PdfHighlight): void {
    const sheet = openSheet(t('highlight'), t('close')); sheet.body.classList.add('reads'); sheet.el.classList.add('hl-sheet');
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const ta = h('textarea', { placeholder: t('notePlaceholder'), rows: '3', style: { width: '100%' }, dir: 'auto' }) as HTMLTextAreaElement;
    ta.value = hl.note ?? '';
    const noteIn = (): void => { hl.note = ta.value.trim() || undefined; hl.noteAt = stampAfter(hl.noteAt); };
    const colors = colorDots(async (cid) => { const typed = !!ta.value.trim() && ta.value.trim() !== hl.note; if (typed) noteIn(); hl.color = cid; await persistHighlights(); if (typed) { scheduleSync(); panel.refresh(); } renderHighlights(hl.page); sheet.close(); }, hl.color);
    sheet.body.append(h('p', { class: 'src', dir: 'auto' }, hl.text.length > 200 ? hl.text.slice(0, 200) + '…' : hl.text), colors, ta);
    sheet.actions.append(
      h('button', { class: 'btn danger small', onclick: async () => { void markDeleted(hl.id); book.pdfHighlights = (book.pdfHighlights ?? []).filter((x) => x.id !== hl.id); await persistHighlights(); renderHighlights(hl.page); panel.refresh(); sheet.close(); offerPutBack(t('hlRemoved'), book.id, 'pdfHighlights', hl, pdfNow, pdfAlive); } }, icon('trash'), t('removeHighlight')),
      h('button', { class: 'btn small', onclick: () => { sheet.close(); textImage(hl.text); } }, icon('images'), t('textAsImage')),
      h('button', { class: 'btn primary small', onclick: async () => { const was = hl.note; noteIn(); await persistHighlights(); scheduleSync(); renderHighlights(hl.page); panel.refresh(); sheet.close(); if (was && !hl.note) offerNoteBack(t('noteDeleted'), book.id, 'pdfHighlights', hl.id, was, pdfNow, pdfAlive); else toast(t('noteSaved')); } }, icon('check'), t('done')));
    setTimeout(() => ta.focus(), 100);
  }

  /** The PDF's lists as stored now (an undo, a redo): drawn again. */
  function pdfNow(b: Book | undefined): void {
    if (!b || !viewer.root.isConnected) return;
    const pages = new Set([...(book.pdfHighlights ?? []), ...(b.pdfHighlights ?? [])].map((x) => x.page));
    book.bookmarks = b.bookmarks; book.pins = b.pins; book.pdfHighlights = b.pdfHighlights;
    renderPins(); for (const p of pages) renderHighlights(p); panel.refresh();
  }
  const pdfAlive = () => viewer.root.isConnected;

  /* ---------- PDF notes: long-press (touch) or right-click (desktop) on a page ---------- */
  function renderPins(): void {
    viewer.root.querySelectorAll('.pdf-pin').forEach((p) => p.remove());
    const list = [...(book.pins ?? [])].sort((a, b) => a.createdAt - b.createdAt);
    viewer.root.dataset.pinStyle = getSettings().pdfNoteStyle;
    list.forEach((pin, i) => {
      const el = viewer.pageElement(pin.page); if (!el) return;
      el.appendChild(h('button', { type: 'button', class: 'pdf-pin', dataset: { color: pin.color }, title: pin.note, 'aria-label': pin.note, style: { left: `${pin.x * 100}%`, top: `${pin.y * 100}%` }, onclick: (e: Event) => { e.stopPropagation(); pinSheet(pin); } },
        getSettings().pdfNoteStyle === 'pin' ? icon('note') : getSettings().pdfNoteStyle === 'dot' ? '' : localDigits(i + 1)));
    });
  }
  function pinSheet(pin: PdfNote | { page: number; x: number; y: number }): void {
    const existing = 'id' in pin ? pin : null;
    const sheet = openSheet(existing ? t('editNote') : t('addNote'), t('close')); sheet.body.classList.add('reads'); sheet.el.classList.add('hl-sheet');
    sheet.body.style.fontFamily = 'var(--font-ui)';
    const ta = h('textarea', { placeholder: t('notePlaceholder'), rows: '4', style: { width: '100%' }, dir: 'auto' }) as HTMLTextAreaElement;
    ta.value = existing?.note ?? '';
    let color: Highlight['color'] = existing?.color ?? getSettings().highlightColor;
    const colors = colorDots((cid) => { color = cid; }, color);
    sheet.body.append(h('p', { class: 'src' }, t('pageOf', { n: pin.page, total: viewer.total })), colors, ta);
    if (existing) sheet.actions.append(h('button', { class: 'btn danger small', onclick: async () => { void markDeleted(existing.id); book.pins = (book.pins ?? []).filter((x) => x.id !== existing.id); await db.updateBook(book.id, (b) => { b.pins = book.pins; }); renderPins(); panel.refresh(); sheet.close(); offerPutBack(t('pageNoteDeleted'), book.id, 'pins', existing, pdfNow, pdfAlive); } }, icon('trash'), t('delete')));
    sheet.actions.append(h('button', { class: 'btn primary small', onclick: async () => {
      const note = ta.value.trim(); if (!note) { ta.focus(); return; }
      if (existing) { existing.note = note; existing.color = color; }
      else book.pins = [...(book.pins ?? []), { id: uid(), page: pin.page, x: pin.x, y: pin.y, note, color, createdAt: Date.now() }];
      await db.updateBook(book.id, (b) => { b.pins = book.pins; }); scheduleSync();
      renderPins(); panel.refresh(); sheet.close(); toast(t('noteSaved'));
    } }, icon('check'), t('done')));
    setTimeout(() => ta.focus(), 80);
  }
  const pointOnPage = (clientX: number, clientY: number) => {
    const el = (document.elementFromPoint(clientX, clientY) as HTMLElement | null)?.closest('.pdf-page') as HTMLElement | null;
    if (!el) return null;
    const r = (PdfViewer.sheetOf(el) ?? el).getBoundingClientRect();
    return { page: Number(el.dataset.page), x: (clientX - r.left) / r.width, y: (clientY - r.top) / r.height };
  };
  // A note on a spot of the page: right-click with a mouse, or «Note on this page» in the menu, then a tap where
  // it goes. (Holding a finger on the page no longer opens one: that is how a selection starts.)
  let lastPointer = 'mouse';
  viewer.scroll.addEventListener('pointerdown', (e) => { lastPointer = e.pointerType || 'mouse'; }, { passive: true });
  viewer.scroll.addEventListener('contextmenu', (e) => { if (lastPointer !== 'mouse' || document.getSelection()?.isCollapsed === false) return; const p = pointOnPage(e.clientX, e.clientY); if (p) { e.preventDefault(); pinSheet(p); } });
  let placingNote = false;
  const placeNote = () => { placingNote = true; viewer.root.classList.add('placing-note'); toast(t('tapWhereNote'), 'info', 4000); };
  const stopPlacing = () => { placingNote = false; viewer.root.classList.remove('placing-note'); };
  viewer.scroll.addEventListener('click', (e) => {
    if (selecting()) return;
    if ((e.target as HTMLElement).closest('.pdf-pin')) return;
    const p = pointOnPage(e.clientX, e.clientY);
    if (!p) return;
    if (placingNote) { stopPlacing(); e.preventDefault(); e.stopPropagation(); pinSheet(p); return; }
    const hl = (book.pdfHighlights ?? []).find((x) => x.page === p.page && x.rects.some(([rx, ry, rw, rh]) => p.x >= rx && p.x <= rx + rw && p.y >= ry && p.y <= ry + rh));
    if (!hl) return;
    e.preventDefault(); e.stopPropagation(); pdfHighlightSheet(hl);
  });
  renderPins();
  onDispose(onSettingsChange(() => renderPins()));

  // Ink: strokes kept with the book, drawn over the pages, and put into the file when exported.
  const { inkLayer } = await import('../ui/ink');
  if (gone()) return;
  let inkTimer = 0;
  ink = inkLayer({
    viewer,
    key: book.id,
    strokes: () => book.ink ?? [],
    save: (list: InkStroke[], removed?: string[]) => {
      book.ink = list; removed?.forEach((id) => void markDeleted(id));
      window.clearTimeout(inkTimer); inkTimer = window.setTimeout(() => { void db.updateBook(book.id, (b) => { b.ink = list; }); scheduleSync(); }, 400);
    },
  });
  reader.append(ink.toolbar); ink.render();
  { const i = ink; onDispose(() => i.dispose()); }
  const { pageStrip } = await import('../ui/pagestrip');
  if (gone()) return;
  strip = pageStrip(viewer, reader);
  { const st = strip; onDispose(() => st.dispose()); }
  async function bytesWithInk(): Promise<Uint8Array> {
    const bytes = new Uint8Array(await file!.arrayBuffer());
    if (!(book.ink ?? []).length) return bytes;
    const { flattenInk } = await import('../pdftools');
    return flattenInk(bytes, book.ink!);
  }
  const pdfName = () => (book.fileName?.replace(/\.pdf$/i, '') || book.title).slice(0, 60);
  async function exportWithInk(): Promise<void> {
    try { const b = new Blob([await bytesWithInk() as BlobPart], { type: 'application/pdf' }); await shareFile(b, `${pdfName()} — ${t('inkNotes')}.pdf`, book.title); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }
  async function printBook(): Promise<void> {
    try { const { printPdf } = await import('../ui/share'); await printPdf(new Blob([await bytesWithInk() as BlobPart], { type: 'application/pdf' }), `${pdfName()}.pdf`); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }
  async function openWithApp(): Promise<void> {
    try { const { openWith } = await import('../ui/share'); await openWith(new Blob([await bytesWithInk() as BlobPart], { type: 'application/pdf' }), `${pdfName()}.pdf`, 'application/pdf'); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  }

  async function addBookmark() {
    const page = viewer.current;
    const excerpt = (await viewer.pageText(page)).trim().replace(/\s+/g, ' ').slice(0, 120);
    const bm: Bookmark = { id: uid(), label: t('pageOf', { n: page, total: viewer.total }), excerpt, locator: { bookId: book.id, page, offset: viewer.currentOffset(), pct: page / viewer.total }, createdAt: Date.now() };
    book.bookmarks = [...(book.bookmarks ?? []), bm]; scheduleSync();
    await db.updateBook(book.id, (b) => { b.bookmarks = book.bookmarks; });
    toast(t('bookmarkAdded'));
    panel.refresh();
  }

  let searchToken = { cancelled: false };
  let rows: HitRows | null = null; onDispose(() => rows?.dispose());
  // The last search, kept (unless asked not to): opened again, the panel shows it as it was, without reading the
  // pages again; and a bar over the page steps through its hits (↑ ↓) without opening the panel each time.
  let lastQ = ''; let lastHits: PdfSearchHit[] = []; let hitAt = -1;
  interface Job { q: string; hits: PdfSearchHit[]; done: number; total: number; running: boolean; token: { cancelled: boolean }; paint?: () => void }
  let job: Job | null = null;
  onDispose(() => { if (job) job.token.cancelled = true; });
  const found = hitBar(root, { open: () => openSearch(lastQ), step: (by) => showHit(hitAt + by), close: () => viewer.clearHits() });
  onDispose(() => found.hide());
  const paintHit = () => { found.show(hitAt, lastHits.length, t('pageOf', { n: lastHits[hitAt].page, total: viewer.total }), () => root.querySelector(`.pdf-page[data-page="${lastHits[hitAt]?.page}"] .textLayer .highlight.current`)?.getBoundingClientRect()); job?.paint?.(); };
  function showHit(i: number) {
    if (!lastHits.length) return; hitAt = (i + lastHits.length) % lastHits.length; const hit = lastHits[hitAt];
    void viewer.highlightOnPage(hit.page, lastQ, hit);
    paintHit();
  }
  /** Search the PDF. It goes on after the panel is closed. `onFound`: told as hits come, and once at the end. */
  function searchPdf(q: string, rules?: Rules, onFound?: (j: Job) => void): Job {
    searchToken.cancelled = true; const token = searchToken = { cancelled: false };
    const j: Job = { q, hits: [], done: 0, total: viewer.total, running: true, token };
    job = j; lastQ = q; lastHits = j.hits; hitAt = -1;
    void (async () => {
      // Pages read before (here, or by the search across books) are not read again.
      if (!viewer.allTexts()) { const stored = await storedPages(book); if (stored) viewer.seedTexts(stored); }
      if (token.cancelled) return;
      await viewer.search(q, (done, total) => { j.done = done; j.total = total; j.paint?.(); }, token, (more) => { if (token.cancelled) return; for (const x of more) j.hits.push(x); onFound?.(j); if (hitAt >= 0 && found.el()) paintHit(); else j.paint?.(); }, rules);
      if (token.cancelled) return;
      j.running = false; onFound?.(j); j.paint?.();
      const all = viewer.allTexts(); if (all) void storePages(book, all);
    })();
    return j;
  }
  /** Come from a result of the search across books, on its page now: the same words looked for here, so this search and its bar
   *  go on from that hit. */
  function hitsRound(sj: SearchJump): void {
    const { q, rules } = soughtBy(sj), page = sj.unit + 1; let looked = false;
    searchPdf(q, rules, (j) => {
      if (looked || (j.running && !((j.hits[j.hits.length - 1]?.page ?? 0) > page))) return;
      looked = true;
      let i = -1; j.hits.forEach((x, k) => { if (x.page === page && Math.abs(x.at - sj.at) < 0.002 && (i < 0 || Math.abs(x.at - sj.at) < Math.abs(j.hits[i].at - sj.at))) i = k; });
      if (i < 0) { i = j.hits.findIndex((x) => x.page > page || (x.page === page && x.at > sj.at)); if (i < 0) i = j.hits.length; j.hits.splice(i, 0, { ...sj, page, excerpt: '' }); }
      hitAt = i; paintHit();
    });
  }
  function openSearch(initial = '') {
    const keep = searchKeep();
    if (!initial && keep && lastQ) initial = lastQ;
    panel.open(t('searchInBook'), [{ id: 'search', label: t('search'), keep: true, render: (body) => {
      const input = h('input', { type: 'search', placeholder: t('searchPlaceholder'), value: initial, style: { width: '100%' }, 'aria-label': t('searchInBook') }) as HTMLInputElement;
      const status = h('div', { style: { color: 'var(--text-dim)', fontSize: '13px', margin: '10px 0' } });
      const list = h('ul', { class: 'plain-list' });
      body.append(input, keepToggle(() => { lastQ = ''; lastHits = []; found.hide(); if (job) { job.token.cancelled = true; job = null; } }), status, list);
      let timer: number | undefined;
      rows?.dispose(); const mine = rows = hitRows(list, body.closest('.panel-body, .panel') ?? body, (i) => { const hit = lastHits[i];
        return [h('li', { class: 'hit' }, h('button', { type: 'button', style: { flexDirection: 'column', alignItems: 'stretch' }, onclick: () => { showHit(i); if (window.innerWidth < 900) panel.dismiss(); } },
          h('span', { class: 'meta' }, t('pageOf', { n: hit.page, total: viewer.total })), h('span', { class: 'ctx', dir: 'auto' }, hit.before, h('mark', null, hit.match), hit.after)))]; });
      // (A search goes on after the panel is closed — a hit tapped while pages are still being read is gone to at
      // once, and the panel opened again shows the same search where it is, not from the first page.)
      const attach = (j: Job) => {
        let shown = -1;
        j.paint = () => {
          if (job !== j || !status.isConnected || rows !== mine) return;
          mine.set(j.hits.length); if (hitAt !== shown) { shown = hitAt; mine.mark(shown); }
          status.textContent = j.running ? `${t('pdfSearching', { n: j.done, total: j.total })}${j.hits.length ? ` · ${t('resultsCount', { n: j.hits.length })}` : ''}` : j.hits.length ? t('resultsCount', { n: j.hits.length }) : t('noResults');
        };
        j.paint();
      };
      const run = () => {
        timer = undefined; const q = input.value.trim(); mine.clear();
        if (tooShort(q)) { if (job) job.token.cancelled = true; job = null; lastQ = ''; lastHits = []; hitAt = -1; found.hide(); viewer.clearHits(); status.textContent = q ? t('searchTooShort') : ''; return; }
        // The same search as last time (done, or still reading pages): its hits as they are.
        if (job && job.q === q && !job.token.cancelled) { attach(job); return; }
        found.hide(); viewer.clearHits(); attach(searchPdf(q));
      };
      input.addEventListener('input', () => { window.clearTimeout(timer); timer = window.setTimeout(run, 350); });
      enterSteps(input, { now: () => { if (timer === undefined) return false; window.clearTimeout(timer); run(); return true; }, step: (by) => { if (window.innerWidth < 900) panel.dismiss(); showHit(hitAt < 0 && by < 0 ? -1 : hitAt + by); } });
      if (initial) run();
      // (Opened again with the last search in it: the caret after the words, so what is typed next follows them —
      // it stood before them, and new letters went in front.)
      setTimeout(() => { input.focus(); try { const n = input.value.length; input.setSelectionRange(n, n); } catch { /* a field that has no selection */ } }, 50);
    } }], undefined, { dock: true });
  }

  function openMore() {
    panel.open(t('more'), [{ id: 'more', label: t('more'), render: (body) => {
      // (What the reader placed in «More», and what the bars had no room for; «Customise buttons» always last.)
      body.append(moreList('pdf', bars.moreIds(), actions, () => panel.close(), () => buttonSheet('pdf')));
    } }]);
  }

  // (Back's steps in a PDF before leaving it: the full screen left, the pen put down, the note not placed after all, the
  // words selected let go. Esc is Back: src/ui/backstack.ts.)
  onDispose(onBack(() => {
    if (isFullscreen()) { void leaveFullscreen(root); return true; }
    if (ink?.on) { ink.setOn(false); return true; }
    if (placingNote) { stopPlacing(); return true; }
    const sel = document.getSelection();
    if (sel && !sel.isCollapsed && sel.anchorNode && root.contains(sel.anchorNode)) { sel.removeAllRanges(); document.querySelectorAll('.sel-toolbar').forEach((x) => x.remove()); return true; }
    return false;
  }));
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || document.querySelector('.sheet')) return;
    if ((e.target as HTMLElement).matches('input, textarea, select')) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.key) {
      case 'ArrowRight': case 'n': case 'PageDown': viewer.goTo(viewer.current + 1); break;
      case 'ArrowLeft': case 'p': case 'PageUp': viewer.goTo(viewer.current - 1); break;
      case 'Home': viewer.goTo(1); break;
      case 'End': viewer.goTo(viewer.total); break;
      case '/': e.preventDefault(); openSearch(); break;
      case '+': case '=': viewer.zoom(0.15); break;
      case '-': case '_': viewer.zoom(-0.15); break;
      case '0': viewer.fitToWidth(); break;
      case 'b': void addBookmark(); break;
      case 'c': openContents('toc'); break;
      case 'v': openPdfOptions(); break;
      case 'g': pageInput.focus(); break;
      case 'f': void toggleFullscreen(root); break;
      default: return;
    }
  };
  window.addEventListener('keydown', onKey);
  onDispose(() => window.removeEventListener('keydown', onKey));
  // (The keys set in Settings and the menu bar's commands: those that mean something in a PDF.)
  const byCommand: Record<string, () => void> = { search: () => openSearch(), toc: () => openContents('toc'), options: () => openPdfOptions(), bookmark: () => void addBookmark(), fullscreen: () => void toggleFullscreen(root), fontUp: () => viewer.zoom(0.15), fontDown: () => viewer.zoom(-0.15) };
  const onCommand = (e: Event) => byCommand[(e as CustomEvent<string>).detail]?.();
  document.addEventListener('kr:command', onCommand);
  onDispose(() => document.removeEventListener('kr:command', onCommand));
}
