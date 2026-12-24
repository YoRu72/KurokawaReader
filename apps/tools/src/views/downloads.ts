// The downloads: every task as a card — its name, a progress bar, speeds, peers, what is left — with pause,
// resume, play, remove; filters over them (all, active, finished, failed) and the options sheet (filter, sort,
// display, as the reader's Library has it); a search; selecting several for one action; the + for a new one.
import { queuePlaces } from '../video/queue';
import { missedSubs, missedText, missedButton, extrasNote } from '../downloads/subsMissed';
import { liveNote, pauseWords, soonAt, stopKeeps } from '../video/live';
import { personStep, takeStep } from '../downloads/failStep';
import { swipeable } from '../ui/swipe';
import { canBrowse, openBrowser } from '../browser';
import { h, icon, iconButton, toast, debounce, keepEvent } from '../ui/dom';
import { t, formatBytes, localDigits, countNum, countLabel } from '../i18n';
import { isStalled, phaseShort, steadyEta, retryLine } from '../downloads/live';
import { getEngine, onEngineChange, displayName, isVideo, platformEngineProblem, retryPlatformEngine } from '../engine';
import { noteOf, countFinished, autoClean } from '../downloads/extras';
import type { Task, TaskState } from '../engine/types';
import { navigate } from '../router';
import { getSettings, onSettingsChange } from '../settings';
import { nativePlatform, ktPlugin } from '../native';
import { allCategories, categoryOf, categoryName } from '../downloads/categories';
import { zoomOf } from '../ui/zoomOf';
import { dlPrefs, applyFilters, sortTasks, groupOf, activeFilters, downloadsOptionsSheet, showRoute } from './downloadsOptions';
import { historyOf, sparkline } from './taskspark';
import { torEngineBadge } from './engineInfo';
import { onBack } from '../ui/backstack';
import { plainEngineError, failureOf, retryWhenOnline, videoWords, videoWordsReady, type Failure } from '../downloads/errors';
import { tabLine, searchButton, twoPanes } from '../ui/phoneHeader';
import { wholeApp } from '../ui/wholeApp';
import { statusLine } from './dlStatusLine';
import { nameNodes, setName, nameDir } from '../ui/fileName';
// (undo-redo) Downloads taken off the list with an Undo are only held out of sight until it is over — every kind,
// a video or a .torrent's too, which the trash cannot put back —, then removed for real; Undo shows them again as
// they were (still downloading, if they were). The list's own files are never deleted this way.
const held = new Set<string>(); const heldWatch = new Set<() => void>();
const heldChanged = (): void => heldWatch.forEach((f) => f());
/** (The stages in Anime and TV & Movies leave them out too.) */
export const heldTasks = { has: (id: string): boolean => held.has(id), on: (f: () => void): (() => void) => { heldWatch.add(f); return () => { heldWatch.delete(f); }; } };
export function removeWithUndo(xs: Task[], label: string): void {
  if (!xs.length) return; const ids = xs.map((x) => x.id); const eng = getEngine();
  const hide = () => { for (const id of ids) held.add(id); heldChanged(); };
  const show = () => { for (const id of ids) held.delete(id); heldChanged(); };
  hide();
  // (ui/undo.ts comes with the first thing to take back; were it not to come, nothing is removed.)
  void import('../ui/undo').then((m) => m.offerUndo(label, show, hide, { commit: async () => { for (const id of ids) { try { await eng.remove(id, false); } catch (er) { held.delete(id); heldChanged(); toast(String((er as Error).message ?? er), 'error'); } } } }), show);
}
/** The add sheet, loaded on the first tap that opens it (it and the video panel are not on the first screen). */
const addSheet = (...a: Parameters<typeof import('./add').addSheet>): void => { void import('./add').then((m) => m.addSheet(...a)); };
/** A download's own menu and the sheets the page opens (views/downloadsMenu.ts): fetched on the first tap that opens one. */
const menu = () => import('./downloadsMenu');
const isMedia = (n: string): boolean => /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp|mp3|m4a|flac|ogg|opus|wav|aac)$/i.test(n);

export const ACTIVE: TaskState[] = ['queued', 'metadata', 'downloading', 'checking', 'seeding'];
// (A state this build does not know — an engine newer than the page — is shown as it came, never as undefined.)
export const stateLabel = (s: TaskState): string => { const k = ({ queued: 'stateQueued', metadata: 'stateMetadata', downloading: 'stateDownloading', seeding: 'stateSeeding', paused: 'statePaused', done: 'stateDone', failed: 'stateFailed', checking: 'stateChecking' } as const)[s]; return k ? t(k) : String(s); };
/** Time left as a clock (3:15, 1:02:40), the way the details page shows it — no unit words to translate. */
export const fmtEta = (s: number): string => { s = Math.max(0, Math.round(s)); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`); };

export function downloadsView(filter = 'all'): HTMLElement & { dispose?: () => void } {
  let tasks: Task[] = []; let raw: Task[] = []; let current = filter; let cat = ''; let query = ''; const picked = new Set<string>(); let selecting = false;
  const list = h('div', { class: 'task-list' });
  const empty = h('div', { class: 'empty', hidden: true }, h('div', { class: 'glyph' }, icon('download')), h('h2', null, t('downloadsEmptyTitle')), h('p', null, t(document.documentElement.classList.contains('pc') ? 'downloadsEmptyBodyPc' : 'downloadsEmptyBody')));
  const chips = h('div', { class: 'chips filter-chips' });
  const problem = platformEngineProblem();
  // (The computer's aria2c not running: why, and a way to start it again here.)
  const note = problem ? h('p', { class: 'hint engine-note' }, icon('info'), h('span', { class: 'grow' }, t('engineUnavailable', { why: problem })),
    h('button', { type: 'button', class: 'btn tonal small', onclick: async (e: Event) => { const b = e.currentTarget as HTMLButtonElement; b.disabled = true; if (await retryPlatformEngine()) note?.remove(); else { b.disabled = false; toast(t('engineUnavailable', { why: platformEngineProblem() ?? '' }), 'error', 5000); } } }, icon('refresh'), t('retry'))) : null;
  // (Downloads the last run left mid-way — the app killed, the phone off: offered back in one tap, once.)
  const recovery = h('div', { class: 'hint recovery-note', hidden: true });
  let recoveryDismissed = false;
  const drawRecovery = () => {
    const cut = tasks.filter((x) => x.meta?.interrupted && x.state !== 'done' && x.state !== 'downloading');
    recovery.hidden = recoveryDismissed || !cut.length; if (recovery.hidden) return;
    recovery.replaceChildren(icon('info'), h('span', { class: 'grow' }, t('recoveryNote', { n: countNum(cut.length) })),
      h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { recoveryDismissed = true; recovery.hidden = true; for (const x of cut) { try { await getEngine().resume(x.id); } catch { /* one at a time */ } } } }, icon('play'), t('resumeAll')),
      h('button', { type: 'button', class: 'btn text small', onclick: () => { recoveryDismissed = true; recovery.hidden = true; } }, t('dismiss')),
      batteryLimited ? h('span', { class: 'recovery-more' }, h('span', { class: 'grow' }, t('recoveryBattery')), h('button', { type: 'button', class: 'btn text small', 'data-act': 'battery', onclick: () => void batteryPlug()?.screenPermission?.({ what: 'battery' }) }, t('recoveryBatteryOpen'))) : '');
  };
  // (An Android phone that limits the app's battery is the usual reason: said with the way to lift it.)
  let batteryLimited = false; const batteryPlug = () => ktPlugin() as unknown as { screenStatus?(): Promise<{ battery?: boolean }>; screenPermission?(o: { what: string }): Promise<unknown> } | null;
  if (nativePlatform() === 'android') void Promise.resolve(batteryPlug()?.screenStatus?.()).then((s) => { if (s?.battery === false) { batteryLimited = true; drawRecovery(); } }).catch(() => undefined);
  const fab = h('button', { type: 'button', class: 'fab', 'aria-label': t('addDownload'), 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; void import('./fabMenu').then((m) => m.fabMenu(b)); } }, icon('plus'), h('span', null, t('addDownload')));
  const title = h('div', { class: 'title' }, h('span', null, t('navDownloads')), h('small', { class: 'count' }));
  const phone = !document.documentElement.classList.contains('pc');
  // (The page's «More»: views/downloadsMore.ts, at its button on a computer. A phone's bar has no room for Select and
  // Translate on screen: they are in it there.)
  const moreMenu = (e: Event) => { keepEvent(e); void import('./downloadsMore').then((m) => m.openDownloadsMore(() => tasks, e, { select: phone ? () => setSelecting(true) : undefined, screen: phone && !!screenBtn && !screenBtn.hidden })); };
  // (The app's browser, opened straight away — no address needed: a site's downloads caught as they start.)
  const browseBtn = canBrowse() ? iconButton('globe', t('browseOpen'), () => openBrowser('')) : null; browseBtn?.classList.add('browse-btn');
  // (Translate on screen, when its add-on is here: its page, where the bubble — or the computer's shortcuts — start.)
  const screenHere = nativePlatform() === 'android' || !!(window.kurokawaTools as unknown as { screenStatus?: unknown } | undefined)?.screenStatus;
  const screenBtn = screenHere ? iconButton('translate', t('scrTitle'), () => navigate('/screen')) : null; screenBtn?.classList.add('screen-btn');
  const showScreen = () => { if (screenBtn) screenBtn.hidden = !getSettings().addons.includes('screen'); }; showScreen();
  const offScreen = onSettingsChange(showScreen);
  const actions = h('div', { class: 'topbar-actions' }, ...(screenBtn && !phone ? [screenBtn] : []), ...(browseBtn && !phone ? [browseBtn] : []), iconButton('more', t('more'), moreMenu));
  // Search, options (with how many filters are on), select
  const searchIn = h('input', { type: 'search', class: 'search-input', placeholder: t('dlSearch'), dir: 'auto', oninput: () => { query = searchIn.value; drawSoon(); } }) as HTMLInputElement; const drawSoon = debounce(() => { if (searchIn.isConnected) draw(); }, 120);
  const searchRow = h('div', { class: 'dl-search', hidden: true }, searchIn);
  const optBtn = iconButton('filter', t('filters'), () => downloadsOptionsSheet(tasks, draw)); optBtn.classList.add('opt-badge');
  const setSearch = (on: boolean) => { searchRow.hidden = !on; if (on) searchIn.focus(); else { searchIn.value = ''; query = ''; draw(); } find?.draw(); };
  const find = phone ? searchButton(() => !searchRow.hidden, setSearch) : null;
  actions.prepend(find?.el ?? iconButton('search', t('search'), () => setSearch(!!searchRow.hidden)), optBtn, ...(phone ? [] : [iconButton('check', t('dlSelect'), () => setSelecting(!selecting))]));
  const selectBar = h('div', { class: 'select-bar', hidden: true });
  // The status bar, as Prism's: total speeds, active · queued, the next scheduled start, the limiter at a tap, free space.
  const statusBar = h('footer', { class: 'dl-status', 'aria-live': 'off' }); let free = -1; let freeAt = 0;
  // (A phone: one slim line, everything it can set behind a tap.)
  const line = phone ? statusLine(() => void import('./downloadsSpeed').then((m) => m.speedSheet({ tasks: () => tasks, folder: folderName, path: dirNow, free: () => free, next: () => { const c = getSettings().schedule; return c.enabled ? nextStart(c) : null; }, saving: () => void import('./downloadsFolder').then((f) => f.savingToSheet(defDir, drawStatus)) }))) : null;
  if (line) statusBar.append(line.el);
  const drawStatus = () => {
    const s = getSettings(); const down = tasks.reduce((a, x) => a + (x.downSpeed || 0), 0); const up = tasks.reduce((a, x) => a + (x.upSpeed || 0), 0);
    const act = tasks.filter((x) => x.state === 'downloading' || x.state === 'metadata' || x.state === 'checking').length; const queued = tasks.filter((x) => x.state === 'queued').length;
    const next = s.schedule.enabled ? nextStart(s.schedule) : null; moving = tasks.filter((x) => x.downSpeed || x.upSpeed).length;
    const lim = s.limits.down; const downText = t('perSecond', { n: formatBytes(down) }); const downWas = statusBar.querySelector('.sb.down > b')?.textContent;
    if (line) line.draw({ down, up, act, queued, lim, free, folder: folderName() }, MO?.rollNodes);
    else statusBar.replaceChildren(...[
      h('span', { class: 'sb down', title: t('sbTotalDown') }, icon('download'), h('b', null, ...(MO ? MO.rollNodes(downText, downWas) : [downText]))),
      up ? h('span', { class: 'sb', title: t('sbTotalUp') }, h('span', { class: 'sb-up' }, '↑'), h('b', null, t('perSecond', { n: formatBytes(up) }))) : null,
      h('span', { class: 'sb' }, t('sbActive', { a: localDigits(act), q: localDigits(queued) })),
      next ? h('span', { class: 'sb' }, icon('clock'), t('sbNext', { time: next })) : null,
      h('span', { class: 'grow' }),
      getEngine().can.limits ? h('button', { type: 'button', class: 'sb sb-btn' + (lim ? ' on' : ''), onclick: () => toggleLimiter() }, icon('flash'), lim ? t('sbLimit', { v: t('perSecond', { n: formatBytes(lim) }) }) : t('sbLimitOff')) : null,
      // (D13: where downloads go — the folder's name; a tap shows the whole path, changes it, opens it, and the layout.)
      h('button', { type: 'button', class: 'sb sb-btn dl-folder', title: dirNow(), 'aria-label': t('dlSavingTo', { folder: dirNow() || folderName() }), onclick: () => void import('./downloadsFolder').then((m) => m.savingToSheet(defDir, drawStatus)) }, icon('folder'), h('b', { dir: 'auto' }, folderName())),
      free >= 0 ? h('span', { class: 'sb' }, t('sbFree', { size: formatBytes(free) })) : null].filter((n): n is HTMLElement => !!n));
    if (!defAsked) { defAsked = true; void (window.kurokawaTools?.defaultDir?.() ?? ktPlugin()?.defaultDir?.().then((r) => r?.dir))?.then((d) => { if (d && d !== defDir) { defDir = d; if (root.isConnected) drawStatus(); } }).catch(() => undefined); }
    if (Date.now() - freeAt > 60000) { freeAt = Date.now(); void import('../archives').then((m) => m.freeSpaceAt(getSettings().downloadDir || '')).then((f) => { if (f !== free) { free = f; drawStatus(); } }).catch(() => undefined); }
  };
  let defDir = ''; let defAsked = false; const dirNow = () => getSettings().downloadDir || defDir;
  const folderName = () => { const d = dirNow(); let v = d; try { v = decodeURIComponent(d); } catch { /* as it is */ } return v.split(/[\\/:]/).filter(Boolean).pop() || t('dlFolderDefault'); };
  const toggleLimiter = () => { void import('../ui/dropzone').then((m) => m.toggleLimiter()); };
  const onLimits = () => drawStatus(); window.addEventListener('kt:limits', onLimits);
  const body = h('div', { class: 'body' }, note, recovery, ...(phone ? [] : [searchRow, chips]), statusBar, empty, list);
  // (The button shrinks to its plus while the list is read down, and is whole again with the first scroll up.)
  if (phone) { let was = 0; body.addEventListener('scroll', () => { const y = body.scrollTop; if (Math.abs(y - was) < 12 && y > 8) return; fab.classList.toggle('mini', y > was && y > 8); was = y; }, { passive: true }); }
  const root = h('div', { class: 'view downloads-view' }, h('header', { class: 'topbar' }, title, actions), ...(phone ? [searchRow, tabLine(chips, body)] : []), body, selectBar, fab) as HTMLElement & { dispose?: () => void; spot?: () => () => void };
  // (Short of space, and watched episodes could give some back: one quiet line, once the page is up — local/lowSpace.ts.
  // The page is kept while another is in front: asked again whenever it is come back to, space may have been made since.)
  let low: HTMLElement | null = null; let lowSoon = 0;
  const lowSpace = () => { clearTimeout(lowSoon); lowSoon = window.setTimeout(() => { if (root.isConnected) void import('../local/lowSpace').then((m) => m.lowSpaceNote()).then((el) => { low?.remove(); low = el; if (el && root.isConnected) recovery.after(el); }).catch(() => undefined); }, 4000); };
  lowSpace(); window.addEventListener('hashchange', lowSpace);
  // (A computer with the room for it: a download's details in a pane beside the list — the list stays where it was;
  // Esc or «Close» shuts it. A narrow window, a phone: the details' own page, as before.)
  const pane = h('aside', { class: 'dl-pane', hidden: true, 'aria-label': t('details') });
  root.append(pane);
  let paneId = ''; let paneView: (HTMLElement & { dispose?: () => void }) | null = null; let unPane: (() => void) | null = null;
  const splitFits = () => (phone ? twoPanes.matches : root.getBoundingClientRect().width >= 1000);
  const markPane = () => list.querySelectorAll<HTMLElement>('.task-card').forEach((c) => { const on = !!paneId && c.dataset.id === paneId; c.classList.toggle('in-pane', on); const b = c.querySelector('.task-main'); if (on) b?.setAttribute('aria-current', 'true'); else b?.removeAttribute('aria-current'); });
  const closePane = (focusRow = true) => {
    if (!paneId) return; const was = paneId; paneId = ''; paneView?.dispose?.(); paneView = null; pane.replaceChildren(); pane.hidden = true; root.classList.remove('dl-split'); unPane?.(); unPane = null; markPane();
    if (focusRow) list.querySelector<HTMLElement>(`.task-card[data-id="${CSS.escape(was)}"] .task-main`)?.focus({ preventScroll: true });
  };
  const openTask = (id: string) => {
    if (!splitFits()) { navigate(`/task/${encodeURIComponent(id)}`); return; }
    if (paneId === id) { pane.querySelector<HTMLElement>('.topbar button')?.focus(); return; }
    paneView?.dispose?.(); paneView = null; paneId = id; root.classList.add('dl-split'); pane.hidden = false; markPane();
    void import('./task').then((m) => { if (paneId !== id || !root.isConnected) return; paneView?.dispose?.(); paneView = m.taskView(id, { onClose: () => closePane() }); pane.replaceChildren(paneView); });
    if (!unPane) unPane = onBack(() => { if (!paneId || !root.isConnected) return false; closePane(); return true; }, 'overlay', 'download details pane');
  };
  const onPaneResize = () => { if (paneId && !splitFits()) { const id = paneId; closePane(false); navigate(`/task/${encodeURIComponent(id)}`); } };
  window.addEventListener('resize', onPaneResize, { passive: true });

  const FILTERS: [string, string][] = [['all', t('filterAll')], ['active', t('filterActive')], ['done', t('filterDone')], ['failed', t('filterFailed')]];
  const catOf = (x: Task) => categoryOf(displayName(x), x.kind);
  const inFilter = (x: Task, k: string) => k === 'all' || (k === 'active' ? ACTIVE.includes(x.state) || x.state === 'paused' : k === 'done' ? x.state === 'done' : x.state === 'failed');
  let chipsKey = '';
  const drawChips = () => {
    const cats = phone ? [] : allCategories().filter((c) => tasks.some((x) => catOf(x).id === c.id));
    // (Each with how many it holds; one with none is left out — unless it is the one chosen.)
    const states = FILTERS.map(([k, label]) => [k, label, tasks.filter((x) => inFilter(x, k)).length] as const).filter(([k, , n]) => n || k === 'all' || k === current);
    // (Drawn again only when they change, not with every push: a press is not lost between two draws, nor the page restyled.)
    const key = JSON.stringify([current, cat, states, localDigits(1), cats.map((c) => [c.id, c.icon, categoryName(c)]), getSettings().sort]); if (key === chipsKey) return; chipsKey = key;
    chips.replaceChildren(...states.map(([k, label, n]) => h('button', { type: 'button', class: 'chip' + (current === k ? ' on' : ''), 'aria-pressed': String(current === k), onclick: () => { current = k; navigate(`/${k === 'all' ? '' : `?f=${k}`}`, true); draw(); } }, label, h('small', { class: 'chip-n' }, localDigits(n)))),
      ...(cats.length > 1 ? [h('span', { class: 'chip-sep' }), ...cats.map((c) => h('button', { type: 'button', class: 'chip' + (cat === c.id ? ' on' : ''), onclick: () => { cat = cat === c.id ? '' : c.id; draw(); } }, icon(c.icon), categoryName(c)))] : []),
      ...(phone ? [] : [h('button', { type: 'button', class: 'chip sort-chip', onclick: () => downloadsOptionsSheet(tasks, draw, 'sort') }, icon('sort'), t((({ queue: 'sortQueue', progress: 'sortProgress', speed: 'sortSpeed', eta: 'sortEta' } as Record<string, string>)[getSettings().sort] ?? `sort_${getSettings().sort}`) as 'sort_added'))]));
    fitChips();
  };
  // (A computer: when the kinds do not all fit beside the states, they start a line of their own, all together with the
  // order at its end — not one kind left alone under the rest.)
  let chipsW = -1;
  const fitChips = () => {
    if (phone || !chips.isConnected) return;
    chips.classList.remove('kinds-own-line'); const kids = Array.from(chips.children) as HTMLElement[]; if (!kids.length) return;
    const top = kids[0].offsetTop; if (kids.some((k) => k.offsetTop > top + 4)) chips.classList.add('kinds-own-line');
  };
  if (!phone && typeof ResizeObserver !== 'undefined') new ResizeObserver(() => { if (chips.clientWidth !== chipsW) { chipsW = chips.clientWidth; fitChips(); } }).observe(chips);
  const shown = () => {
    const list = tasks.filter((x) => inFilter(x, current) && (!cat || catOf(x).id === cat));
    return sortTasks(applyFilters(list, query));
  };
  const cards = new Map<string, HTMLElement>(); const heads = new Map<string, HTMLElement>();
  // (The list as one line: the rows and, when grouped, the groups' headings among them. A row's `in` is its group.)
  interface Group { label: string; items: Task[]; m: Task['meta']; go: string | null }
  type Item = { id: string; in: string; x: Task; g?: undefined } | { id: string; in: string; g: Group };
  let strip: Item[] = [];
  // (The window over a long list: what of the line stands from `start` to `end`, a few screens around what is seen; the
  // rest is stood for by its height as last measured, or by a row's usual one.)
  const WINDOW_MIN = 200; let rowH = 76; let win: { start: number; end: number } | null = null;
  const tall = new Map<string, number>(); let tallFor = ''; let tops: number[] | null = null;
  const topPad = h('div', { class: 'task-pad', 'aria-hidden': 'true' }); const bottomPad = h('div', { class: 'task-pad', 'aria-hidden': 'true' });
  const topsOf = (): number[] => { if (!tops) { tops = [0]; for (const it of strip) tops.push(tops[tops.length - 1] + (tall.get(it.id) ?? (it.g ? 44 : rowH))); } return tops; };
  const windowOf = (): { start: number; end: number } => {
    const z = zoomOf(list), n = strip.length, at = topsOf(), y = -list.getBoundingClientRect().top / z; const per = Math.ceil((window.innerHeight || 800) / z / rowH);
    let first = 0; while (first < n && at[first + 1] <= y) first++;
    return { start: Math.max(0, Math.min(n - 1, first - per)), end: Math.min(n, first + per * 2 + 2) };
  };
  // (Read before anything is moved, at the start of a scroll's frame: read after, the page was laid out once more for it.)
  const measureRows = () => {
    const now = `${list.className} ${list.offsetWidth}`; if (now !== tallFor) { tallFor = now; tall.clear(); tops = null; }
    const cs = [...list.children] as HTMLElement[]; const ys = cs.map((c) => c.offsetTop); let sum = 0, n = 0;
    cs.forEach((c, i) => { const id = c.dataset.id ?? c.dataset.group; const hgt = ys[i + 1] - ys[i]; if (!id || !(hgt > 0)) return; if (Math.abs(hgt - (tall.get(id) ?? 0)) > 1) { tall.set(id, hgt); tops = null; } if (c.dataset.id) { sum += hgt; n++; } });
    if (n && sum / n > 20 && Math.abs(sum / n - rowH) > 1) { rowH = sum / n; tops = null; }
  };
  let scrollFrame = 0;
  // (Scrolled: only the window moved over the list as last drawn — not the whole draw, which filters, sorts and counts
  // every task: a frame of a fling over 2,000 rows cost that much each time.)
  const onScroll = () => { if (!win || scrollFrame || !root.isConnected) return; scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (!win) return; measureRows(); const r = windowOf(); if (Math.abs(r.start - win.start) >= 4 || Math.abs(r.end - win.end) >= 4) placeRows(windowRows(r)); }); };
  const nodeOf = (it: Item): HTMLElement => (it.g ? headFor(it.id, it.g) : cardFor(it.x));
  // (By a scroll, what is already there is as the last drawing left it: only what comes in is made.)
  const windowRows = (at?: { start: number; end: number }): HTMLElement[] => {
    const r = at ?? windowOf(); win = r; const y = topsOf();
    topPad.style.height = `${Math.max(0, y[r.start] - 10)}px`; bottomPad.style.height = `${Math.max(0, y[strip.length] - y[r.end] - 10)}px`;
    return [...(r.start > 0 ? [topPad] : []), ...strip.slice(r.start, r.end).map((it) => (at && (it.g ? heads : cards).get(it.id)) || nodeOf(it)), ...(r.end < strip.length ? [bottomPad] : [])];
  };
  const placeRows = (nodes: HTMLElement[]) => {
    const keep = new Set(nodes);
    for (const [id, el] of cards) if (!keep.has(el)) { el.remove(); cards.delete(id); }
    for (const pad of [topPad, bottomPad]) if (!keep.has(pad)) pad.remove();
    for (const [k, el] of heads) if (!keep.has(el)) { el.remove(); heads.delete(k); }
    nodes.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null); });
    // (Rows brought in by a scroll while choosing: their marks as chosen.)
    if (selecting) for (const [id, el] of cards) { const on = picked.has(id); if (el.classList.contains('picked') !== on) { el.classList.toggle('picked', on); const cb = el.querySelector<HTMLInputElement>('.task-pick'); if (cb) cb.checked = on; } }
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true }); window.addEventListener('resize', onScroll);
  let places = new Map<string, number>();
  // (ui/motion.ts, asked for once there is something to move: rows closing up when others leave, digits that roll. Until
  // it is here the list is drawn without.)
  let moving = 0; let MO: typeof import('../ui/motion') | null = null; let moAsked = false; let order = '';
  const motion = () => { if (!moAsked) { moAsked = true; void import('../ui/motion').then((m) => { MO = m; }).catch(() => undefined); } return MO; };
  const placed = (nodes: HTMLElement[]) => {
    const now = nodes.map((n) => n.dataset.id ?? '').join(); const moved = order && now !== order && root.isConnected; order = now;
    const M = tasks.length ? motion() : null; if (moved && M) M.slide(list, () => placeRows(nodes)); else placeRows(nodes);
  };
  // (A few at once only: with dozens of them moving, digits rolling in every row would keep a phone drawing without a pause.)
  const rolling = (x: Task): boolean => moving <= 6 && (x.state === 'downloading' || x.state === 'seeding') && document.visibilityState === 'visible';
  const draw = () => {
    places = queuePlaces(tasks);
    if (!videoWordsReady() && tasks.some((x) => x.kind === 'video' && x.state === 'failed')) void videoWords().then(draw, () => undefined);
    drawChips(); drawRecovery();
    const P = dlPrefs(); const vis = shown();
    optBtn.dataset.n = String(activeFilters(P));
    list.className = `task-list look-${P.look}`;
    (title.querySelector('.count') as HTMLElement).textContent = tasks.length ? (vis.length !== tasks.length ? t('dlCountOf', { n: localDigits(vis.length), all: countNum(tasks.length) }) : countLabel(tasks.length)) : '';
    empty.hidden = tasks.length > 0; body.classList.toggle('dl-none', !empty.hidden); body.classList.toggle('dl-grouped', P.group !== 'none' && vis.length > 0);
    for (const id of [...picked]) if (!tasks.some((x) => x.id === id)) picked.delete(id);
    // The order of the list: under each group's heading when grouped (groups in the order they first come).
    strip = []; tops = null;
    if (P.group === 'none') strip = vis.map((x) => ({ id: x.id, in: '', x }));
    else {
      const groups = new Map<string, Group>();
      for (const x of vis) { const g = groupOf(x, P.group)!; const e = groups.get(g.key) ?? groups.set(g.key, { label: g.label, items: [], m: x.meta, go: P.group === 'show' ? showRoute(x.meta) : null }).get(g.key)!; e.items.push(x); }
      for (const [key, g] of groups) {
        if (g.go) g.items.sort((a, b) => (a.meta?.season ?? 0) - (b.meta?.season ?? 0) || (a.meta?.episode ?? 0) - (b.meta?.episode ?? 0));
        strip.push({ id: `group:${key}`, in: key, g }, ...g.items.map((x) => ({ id: x.id, in: key, x })));
      }
    }
    // (A long list — more than WINDOW_MIN — keeps in the page only the rows and headings near the screen, with spacers
    // standing for the rest: 2,000 finished downloads are a screenful of rows, not 56,000 nodes. Selection, search,
    // filters, sort and Undo work on the data, so they see every row; the rows come back as they are scrolled to.)
    let nodes: HTMLElement[]; if (vis.length > WINDOW_MIN) nodes = windowRows(); else { win = null; nodes = strip.map(nodeOf); }
    placed(nodes);
    if (!vis.length && tasks.length) list.append(h('p', { class: 'empty small' }, t('noResults'), query ? wholeApp(() => query) : null));
    else list.querySelector(':scope > p.empty')?.remove();
    drawSelectBar(); drawStatus(); tickIfWaiting();
  };
  // (By show, as Harbor has it: the cover, the title — a way to the show's page —, its episodes in order, their size.)
  const headFor = (id: string, { label, items, m, go }: Group): HTMLElement => {
    let hd = heads.get(id); if (!hd) { hd = h('h3', { class: 'task-group', 'data-group': id }); heads.set(id, hd); }
    if (go) { hd.className = 'task-group show-group'; hd.replaceChildren(m?.cover ? h('img', { src: m.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'sg-noimg' }, icon('film')), h('button', { type: 'button', class: 'grow sg-go', title: t('dlGoToShow'), onclick: () => navigate(go) }, h('span', { class: 'sg-title', dir: 'auto' }, label), h('small', null, [m?.anilistId || m?.season !== undefined ? t('dlShowEps', { n: localDigits(items.length) }) : '', formatBytes(items.reduce((a, x) => a + (x.done || 0), 0))].filter(Boolean).join(' · ')))); }
    else { hd.className = 'task-group'; hd.replaceChildren(h('span', null, label), h('small', null, localDigits(items.length))); }
    return hd;
  };
  const cardFor = (x: Task): HTMLElement => { let el = cards.get(x.id); if (!el) { el = card(x); cards.set(x.id, el); } else update(el, x); return el; };
  /* ---------- several at once ---------- */
  const setSelecting = (on: boolean) => { selecting = on; if (!on) picked.clear(); root.classList.toggle('selecting', on); draw(); };
  const pick = (x: Task) => { if (picked.has(x.id)) picked.delete(x.id); else picked.add(x.id); if (!picked.size) { setSelecting(false); return; } draw(); };
  const drawSelectBar = () => {
    // (The marks first: rows left marked after Esc or the bar's close button.)
    for (const [id, el] of cards) { el.classList.toggle('picked', picked.has(id)); const cb = el.querySelector<HTMLInputElement>('.task-pick'); if (cb) cb.checked = picked.has(id); }
    selectBar.hidden = !selecting; if (!selecting) return;
    const sel = tasks.filter((x) => picked.has(x.id)); const eng = getEngine();
    const each = (fn: (x: Task) => Promise<unknown>, done?: string) => () => void Promise.all(sel.map(fn)).then(() => { if (done) toast(done); setSelecting(false); }).catch((e) => toast(String((e as Error).message ?? e), 'error'));
    const links = sel.map((x) => x.source.magnet ?? x.source.url).filter(Boolean).join('\n');
    selectBar.replaceChildren(iconButton('close', t('close'), () => setSelecting(false)), h('span', { class: 'grow' }, t('dlSelected', { n: localDigits(sel.length) })),
      iconButton('list', t('dlSelectAll'), () => { for (const x of shown()) picked.add(x.id); draw(); }),
      ...(sel.some((x) => ACTIVE.includes(x.state)) && eng.can.pause ? [iconButton('pause', t('pause'), each((x) => (ACTIVE.includes(x.state) ? eng.pause(x.id) : Promise.resolve())))] : []),
      ...(sel.some((x) => x.state === 'paused' || x.state === 'failed') ? [iconButton('play', t('resume'), each((x) => (x.state === 'paused' || x.state === 'failed' ? eng.resume(x.id) : Promise.resolve())))] : []),
      ...(links ? [iconButton('copy', t('copyLink'), () => void import('./cardActions').then((m) => m.copyAndSay(links)))] : []),
      iconButton('trash', t('removeTask'), () => void menu().then((m) => m.removeSheet(sel, () => setSelecting(false)))));
  };
  const bar = (x: Task) => (x.total > 0 ? Math.min(100, (x.done / x.total) * 100) : 0);
  // (A computer lays the line's sizes, speed and time left out in columns: each such part named for the CSS.)
  const kinds = new Map<string, string>(); const k = (s: string, n: string) => (kinds.set(s, n), s);
  const line2 = (x: Task): string[] => {
    // (A failure says its reason first — on a phone the line is cut at its end, where the reason was —; one waiting to ask
    // the server again says why and counts down to it.)
    const show = dlPrefs().show; const fail = x.state === 'failed' ? failureOf(x.error, x.kind) : null; const wait = retryLine(x, fmtEta);
    const begins = x.state === 'paused' && soonAt(x) !== null;   // (a premiere waited for: its hour, not «Paused»)
    const parts: string[] = [fail ? fail.short ?? fail.text : wait ?? (x.heldBy === 'metered' ? t('heldMetered') : x.heldBy === 'battery' ? t('heldBattery') : x.heldBy === 'space' ? t('heldSpace') : begins ? liveNote(x) : stateLabel(x.state))];
    if (!show.size) { /* sizes hidden */ } else if (x.total > 0) parts.push(k(t('bytesOf', { done: formatBytes(x.done), total: formatBytes(x.total) }), 'sz'));
    // (Its size not known: a computer's Size column says «—» (with what came so far) rather than stay empty; a phone's line
    // says what came.)
    else if (document.documentElement.classList.contains('pc')) parts.push(k(x.done && x.meta?.live ? formatBytes(x.done) : x.done ? t('bytesOf', { done: formatBytes(x.done), total: '—' }) : '—', 'sz')); else if (x.done) parts.push(formatBytes(x.done));
    if (x.state === 'downloading' || x.state === 'metadata') { if (x.downSpeed && show.speed) parts.push(k(t('speedDown', { s: t('perSecond', { n: formatBytes(x.downSpeed) }) }), 'sp')); const eta = steadyEta(x); if (eta !== undefined && show.eta && !wait) parts.push(k(t('etaLeft', { t: fmtEta(eta) }), 'eta')); }
    if ((x.kind === 'video' || x.meta?.hls) && (x.state === 'downloading' || x.state === 'metadata')) { const m = x.meta ?? {}; if (m.frags) parts.push(t('hlsPieces', { i: localDigits(String(m.frag ?? 0)), n: localDigits(String(m.frags)) })); if (m.phase) parts.push(phaseShort(m.phase)); }
    if (x.state === 'downloading' && isStalled(x)) parts.push(t('stalled'));
    // (A waiting video's place first after its state: on a phone the line is cut at its end.)
    { const n = wait ? 0 : places.get(x.id); if (n) parts.splice(1, 0, t('vQueuedAt', { n: localDigits(n) })); }
    if (x.kind === 'torrent' && x.state === 'downloading' && x.readyFile !== undefined && x.readyFile >= 0) parts.push(`▶ ${t('readyToPlay')}`);
    if (x.meta?.dhtFallback && x.state === 'downloading' && !x.peers && !x.seeds) parts.push(t('dhtAsked'));
    if (x.state === 'seeding' && x.upSpeed) parts.push(k(t('speedUp', { s: t('perSecond', { n: formatBytes(x.upSpeed) }) }), 'sp'));
    if (show.peers && x.kind === 'torrent' && (x.peers !== undefined || x.seeds !== undefined) && x.state !== 'done') parts.push(t('peersSeeds', { peers: localDigits(x.peers ?? 0), seeds: localDigits(x.seeds ?? 0) }));
    { const b = torEngineBadge(x); if (b) parts.push(b); }   // (stage M3: debuggable builds only)
    if (x.state === 'failed' && x.error && !fail) parts.push(plainEngineError(x.error) ?? x.error);
    if (missedSubs(x).length) parts.push(missedText(x));
    if (extrasNote(x)) parts.push(extrasNote(x)); if (liveNote(x) && !begins) parts.push(liveNote(x));
    { const n = noteOf(x.id); if (n) parts.push(`✎ ${n}`); }
    return parts;
  };
  // (D4b: each part of the line kept whole — the state, the sizes, the speed are never cut or eaten by an ellipsis; when
  // they do not fit on one line the line wraps between parts. The first part of a failure — its reason — may wrap itself.)
  const fillLine = (el: HTMLElement, x: Task) => {
    let parts = line2(x); const why = x.state === 'failed' || el.closest('.waiting') !== null;
    // (A computer's row has one place for what has no column of its own — the pieces, the phase, a note —: they share it.)
    if (document.documentElement.classList.contains('pc')) { const rest = parts.filter((p, i) => i > 0 && !kinds.has(p)); if (rest.length > 1) parts = parts.filter((p) => !rest.includes(p) || p === rest[0]).map((p, i) => (i > 0 && p === rest[0] ? rest.join(' · ') : p)); }
    // (The speed's changed digits roll to the new ones.)
    const M = rolling(x) ? motion() : null; const was = M ? el.querySelector('[data-k="sp"]')?.textContent : null;
    el.replaceChildren(...parts.flatMap((p, i) => [...(i ? [h('span', { class: 'sep' }, ' · ')] : []), h('span', { class: (i === 0 && why) || p.length > 28 ? 'lp why' : 'lp', 'data-k': i ? kinds.get(p) ?? 'x' : 'st' }, ...(was && kinds.get(p) === 'sp' ? M!.rollNodes(p, was) : [p]))]));
  };
  const card = (x: Task): HTMLElement => {
    const el = h('article', { class: `task-card state-${x.state}` + (x.id === paneId ? ' in-pane' : ''), dataset: { id: x.id } },
      h('input', { type: 'checkbox', class: 'task-pick', 'aria-label': t('dlSelect'), onclick: (e: Event) => { e.stopPropagation(); pick(tasks.find((y) => y.id === x.id) ?? x); } }),
      h('button', { type: 'button', class: 'task-main', onclick: () => { if (selecting) pick(tasks.find((y) => y.id === x.id) ?? x); else openTask(x.id); },
        oncontextmenu: (e: Event) => { e.preventDefault(); const cur = tasks.find((y) => y.id === x.id) ?? x; // (A computer's right-click: its menu at the pointer; a phone's long press: choosing.)
          if (document.documentElement.classList.contains('pc') && !selecting) { taskMenu(cur, e); return; } if (!selecting) setSelecting(true); pick(cur); } },
        h('span', { class: 'task-kind' }, icon(x.kind === 'torrent' ? 'magnet' : catOf(x).icon)),
        h('span', { class: 'task-text' }, h('span', { class: 'task-name', dir: nameDir(displayName(x)) }, ...nameNodes(displayName(x))), h('span', { class: 'task-line dots' }), h('span', { class: 'task-bar' }, h('i')))),
      h('span', { class: 'task-actions' }));
    // (A phone: swiped to the right, its first action — pause, resume, retry —; to the left, removed (Undo).)
    swipeable(el, () => { const cur = tasks.find((y) => y.id === x.id) ?? x; const eng = getEngine(); const f = cur.state === 'failed' ? failureOf(cur.error, cur.kind) : null; const own = personStep(f);
      const right = ACTIVE.includes(cur.state) && eng.can.pause ? { ...pauseWords(cur), run: () => void eng.pause(cur.id).catch((er) => toast(String(er.message ?? er), 'error')) }
        : own ? { ...own, run: () => void takeStep(cur, f!) }
        : cur.state === 'paused' || cur.state === 'failed' ? { label: t(cur.state === 'failed' ? 'retry' : cur.heldBy ? 'downloadNow' : 'resume'), icon: cur.state === 'failed' ? 'refresh' : 'play', run: () => void eng.resume(cur.id, !!cur.heldBy).catch((er) => toast(String(er.message ?? er), 'error')) } : null;
      // (Off the list only, with Undo; its files stay — the ⋮ asks about those. Settings › «Swiping a download» turns the sides round.)
      const gone = { label: t('removeTask'), icon: 'trash', run: () => removeWithUndo([cur], t('tasksRemoved', { n: countNum(1) })) };
      return getSettings().dlSwipe === 'remove' ? { right: gone, left: right } : { right, left: gone }; }, icon, () => !selecting && getSettings().dlSwipe !== 'off');
    update(el, x); return el;
  };
  // (Keyed rows, each redrawn only when what it shows changed: a progress push of a long list touches the few rows that
  // moved, not every row's text and buttons — tests/rowpatch.cjs measures a list of 200 with 5 under way.)
  const seen = new WeakMap<HTMLElement, { key: string; acts: string }>();
  const rowKey = (x: Task): string => { const m = x.meta ?? {}; const P = dlPrefs(); return [x.state, x.state === 'failed' && videoWordsReady(), x.done, x.total, x.downSpeed, x.upSpeed, x.eta, displayName(x), x.error, x.heldBy, x.peers, x.seeds, x.readyFile, m.phase, m.frag, m.frags, m.dhtFallback, m.subsMissed?.join(), m.subsTrying, m.extrasMissed, liveNote(x), noteOf(x.id), places.get(x.id), x.state === 'downloading' && isStalled(x), JSON.stringify(P.show), P.look, x.retryAt ? Math.ceil((x.retryAt - Date.now()) / 1000) : 0, x.retryWhy, Math.round((steadyEta(x) ?? -1) / 5)].join('|'); };
  const update = (el: HTMLElement, x: Task) => {
    const key = rowKey(x); const was = seen.get(el); if (was && was.key === key) return;
    const fail = x.state === 'failed' ? failureOf(x.error, x.kind) : null; const actsKey = `${x.state}|${stopKeeps(x)}|${x.heldBy ?? ''}|${displayName(x)}|${x.files?.length ?? 0}|${fail?.step ?? ''}${fail?.noRetry || fail?.own ? '!' : ''}|${missedSubs(x).join()}${x.meta?.subsTrying ?? ''}`;
    { const hst = historyOf(x); const old = el.querySelector('.kt-spark'); const sp = x.state === 'downloading' ? sparkline(hst) : null; if (sp) { if (old) old.replaceWith(sp); else el.querySelector('.task-text')?.append(sp); } else old?.remove(); }
    { const keep = ['swiping', 'swipe-r', 'swipe-l', 'armed'].filter((c) => el.classList.contains(c)); el.className = `task-card state-${x.state}`; el.classList.add(...keep); el.classList.toggle('waiting', !!retryLine(x, fmtEta)); }
    setName(el.querySelector('.task-name') as HTMLElement, displayName(x));
    fillLine(el.querySelector('.task-line') as HTMLElement, x);
    // (The fill is a full-width bar scaled — eased by the compositor, not by laying out the whole list on every frame
    // as an eased width did: tests/rowpatch.cjs.)
    { const fill = el.querySelector('.task-bar i') as HTMLElement; fill.style.transform = `scaleX(${(bar(x) / 100).toFixed(4)})`; }
    (el.querySelector('.task-bar') as HTMLElement).classList.toggle('busy-any', x.state === 'metadata' || x.state === 'checking' || (x.state === 'downloading' && !(x.total > 0)));
    seen.set(el, { key, acts: actsKey }); if (was && was.acts === actsKey) return;
    const acts = el.querySelector('.task-actions') as HTMLElement; acts.replaceChildren();
    const eng = getEngine();
    if (ACTIVE.includes(x.state) && eng.can.pause) acts.append(iconButton(pauseWords(x).icon, pauseWords(x).label, (e) => { e.stopPropagation(); void eng.pause(x.id).catch((er) => toast(String(er.message ?? er), 'error')); }));
    if (x.state === 'paused') acts.append(iconButton('play', t(x.heldBy ? 'downloadNow' : 'resume'), (e) => { e.stopPropagation(); void eng.resume(x.id, !!x.heldBy).catch((er) => toast(String(er.message ?? er), 'error')); }));
    // (A failure only the person can mend — a check, an age, a country —: its step alone, never «Try again»; nor beside a step that goes on by itself.)
    if (x.state === 'failed' && !fail?.noRetry && !fail?.own) acts.append(iconButton('refresh', t('retry'), (e) => { e.stopPropagation(); void eng.resume(x.id).catch(() => eng.remove(x.id, false).then(() => eng.add({ source: x.source, dir: x.dir, name: x.name, meta: x.meta }))).catch((er) => toast(String(er.message ?? er), 'error')); }));
    // (The step that helps this failure, on the card itself: a new link — the bytes here kept —, another folder, the page.)
    if (x.state === 'failed' && fail) { const b = nextStep(x, fail); if (b) acts.append(b); }
    { const b = missedButton(x); if (b) acts.append(b); }
    if (x.state === 'done' && isVideo(displayName(x))) acts.append(iconButton('play', t('play'), (e) => { e.stopPropagation(); void import('./player').then((m) => m.playTaskFile(x, x.files.find((f) => isVideo(f.path))?.index ?? 0)).catch((er) => toast(String(er.message ?? er), 'error')); }));
    // (Done: a video or a sound plays in the app; anything else opens in the system's viewer.)
    else if (x.state === 'done' && eng.open) { const media = x.files.some((f) => f.priority > 0 && isMedia(f.path)) || isMedia(x.name); acts.append(iconButton(media ? 'play' : 'external', t(media ? 'play' : 'open'), (e) => { e.stopPropagation(); if (media) { void import('./player').then((m) => m.playTaskFile(x, x.files.find((f) => f.priority > 0 && isMedia(f.path))?.index ?? 0)).catch((er) => toast(String((er as Error).message ?? er), 'error')); return; } void eng.open!(x.id).catch((er) => toast(String(er.message ?? er) === 'notFound' ? t('fileGone') : String(er.message ?? er), 'error')); })); }
    acts.append(iconButton('more', t('more'), (e) => { e.stopPropagation(); taskMenu(tasks.find((y) => y.id === x.id) ?? x, e); }));
  };
  const nextStep = (x: Task, f: Failure): HTMLElement | null => {
    const eng = getEngine(); const mark = (b: HTMLElement, act: string) => { b.dataset.act = act; return b; };
    const own = personStep(f); if (own) return mark(iconButton(own.icon, own.label, (e) => { e.stopPropagation(); void takeStep(tasks.find((z) => z.id === x.id) ?? x, f); }), f.step);
    if (f.step === 'newUrl' && x.kind === 'http' && eng.setUrl) return mark(iconButton('link', t('newLinkShort'), (e) => { e.stopPropagation(); const y = tasks.find((z) => z.id === x.id) ?? x; void menu().then((m) => m.newUrlSheet(y)); }), 'newUrl');
    if (f.step === 'update') return mark(iconButton('download', t('videoUpdate'), (e) => { e.stopPropagation(); void import('../video/updateAsk').then((m) => m.updateAndSay(true)).then(() => eng.resume(x.id)).catch(() => undefined); }), 'update');
    if (f.step === 'chooseFolder') return mark(iconButton('folder', t('pickFolderShort'), (e) => { e.stopPropagation(); const y = tasks.find((z) => z.id === x.id) ?? x; void menu().then((m) => m.intoAnotherFolder(y)); }), 'chooseFolder');
    if (f.step === 'browser' && x.source.url && canBrowse()) return mark(iconButton('globe', t('openInBrowser'), (e) => { e.stopPropagation(); openBrowser(x.source.url!); }), 'browser');
    return null;
  };
  // (A card counting down to its next try is redrawn each second while there is one; the clock stops with the last.)
  let tickTimer = 0;
  const tickIfWaiting = () => { const any = tasks.some((x) => (x.state === 'downloading' || (x.state === 'queued' && x.retryWhy === 'limited')) && (x.retryAt ?? 0) > Date.now()); if (any && !tickTimer) tickTimer = window.setInterval(() => { if (!root.isConnected) return; if (!tasks.some((x) => (x.state === 'downloading' || x.state === 'queued') && (x.retryAt ?? 0) > Date.now() - 1000)) { window.clearInterval(tickTimer); tickTimer = 0; } draw(); }, 1000); };
  const taskMenu = (x: Task, at?: Event) => { keepEvent(at); void menu().then((m) => m.openTaskMenu(x, at, { details: () => openTask(x.id) })); };
  let cleaned = false; const got = (all: Task[]) => { const ts = all.filter((x) => x.meta?.kind !== 'trailer'); raw = ts; tasks = ts.filter((x) => !held.has(x.id)); countFinished(ts); if (ts.some((x) => (x.meta?.megaKey || x.meta?.gdrive) && (x.state === 'failed' || x.state === 'done'))) void import('../downloads/cloud').then((c) => c.watch(getEngine(), ts)); if (!cleaned && ts.length) { cleaned = true; void autoClean(ts).then((n) => { if (n) toast(t('autoCleaned', { n: countNum(n) })); }); } paintSoon(); };
  // (Pushes come several times a second with downloads under way: the list is drawn at most once a frame and four
  // times a second — text nobody reads faster —, and not at all while the page is hidden: the latest list is kept and
  // drawn when it is shown again. The first list, and a change of what is shown (a task added, gone, its state), at once.)
  let paintAt = 0; let paintFrame = 0; let paintTimer = 0; let lastShape = '';
  const shape = () => tasks.map((x) => `${x.id}:${x.state}`).join(',');
  const paintNow = () => { if (putAway()) { missed = true; paintFrame = 0; return; } missed = false; paintFrame = 0; window.clearTimeout(paintTimer); paintTimer = 0; paintAt = performance.now(); lastShape = shape(); draw(); };
  // (Kept while another page is in front: nothing of it is seen, so it is drawn when it is given back.)
  let shownOnce = false; let missed = false; const putAway = () => { if (root.isConnected) shownOnce = true; return shownOnce && !root.isConnected; };
  // (No sliding into place then: what came meanwhile stands there at once, and the place is measured on rows that stand still.)
  const onReturn = () => { if (missed && root.isConnected) { order = ''; paintNow(); } }; window.addEventListener('kt:returned', onReturn);
  const paintSoon = () => {
    if (document.visibilityState === 'hidden') return; if (putAway()) { missed = true; return; }
    if (!paintAt || shape() !== lastShape) { cancelAnimationFrame(paintFrame); paintNow(); return; }
    if (paintFrame || paintTimer) return; const wait = Math.max(0, 250 - (performance.now() - paintAt));
    paintTimer = window.setTimeout(() => { paintTimer = 0; paintFrame = requestAnimationFrame(paintNow); }, wait);
  };
  const onVis = () => { if (document.visibilityState === 'visible' && root.isConnected) paintNow(); }; document.addEventListener('visibilitychange', onVis);
  let off = getEngine().onChange(got);
  retryWhenOnline(() => getEngine().list(), (id) => getEngine().resume(id), (n) => toast(t('onlineResumed', { n: localDigits(n) })));
  const offEngine = onEngineChange((e) => { off(); off = e.onChange(got); });
  const reheld = () => { tasks = raw.filter((x) => !held.has(x.id)); for (const id of held) picked.delete(id); draw(); }; heldWatch.add(reheld);
  draw();
  if (!phone) void import('./dlPc').then((m) => m.dlPc(list, empty, draw)); // (a computer: the columns' header — desk.css)
  // Keys (Prism's): F search, A select all, Delete remove the selected, Space pause/resume them, Escape leave.
  const onKey = (e: KeyboardEvent) => {
    if (!root.isConnected || document.querySelector('.sheet')) return;
    const el = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { if (e.key === 'Escape' && el === searchIn) setSearch(false); return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); setSearch(true); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); if (!selecting) setSelecting(true); for (const x of shown()) picked.add(x.id); draw(); }
    else if (e.key === 'Escape' && selecting) { e.preventDefault(); setSelecting(false); }
    // (A computer: Delete on the download that has the focus — removed after the same question as its menu's «Remove».)
    else if (e.key === 'Delete' && !selecting && !mod && el.closest('.task-card')) { const id = (el.closest('.task-card') as HTMLElement).dataset.id; const x = tasks.find((y) => y.id === id); if (x) { e.preventDefault(); void menu().then((m) => m.removeSheet([x])); } }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selecting && picked.size) { e.preventDefault(); const xs = tasks.filter((x) => picked.has(x.id)); setSelecting(false); removeWithUndo(xs, t('tasksRemoved', { n: countNum(xs.length) })); }
    else if (e.key === ' ' && selecting && picked.size) { e.preventDefault(); const eng = getEngine(); void Promise.all(tasks.filter((x) => picked.has(x.id)).map((x) => (x.state === 'paused' || x.state === 'failed' ? eng.resume(x.id) : ACTIVE.includes(x.state) ? eng.pause(x.id) : Promise.resolve()))); }
  };
  window.addEventListener('keydown', onKey);
  // (Back: out of the selection first, then the search closed — before the app is left.)
  const unBack = onBack(() => { if (!root.isConnected) return false; if (selecting) setSelecting(false); else if (!searchRow.hidden) setSearch(false); else return false; return true; }, 'selection');
  // (Put away and given back: what stood on the screen stands there again, whatever came or went above it meanwhile — a
  // long list has only the rows near the screen, the rest stood for by guess. Held by a row that kept its group and both
  // its neighbours, the one that moved least: one that finished meanwhile may stand far off, and is not followed. With
  // none left the list stays scrolled as it was. At its start it stays there.)
  const beside = (i: number) => JSON.stringify([strip[i].in, strip[i - 1]?.id, strip[i + 1]?.id]);
  const placesInLine = () => new Map(strip.map((it, i) => [it.id, i]));
  root.spot = () => {
    const box = body.scrollTop > 0 ? body : document.scrollingElement!; if (!(box.scrollTop > 0)) return () => undefined;
    if (win) measureRows(); const edge = Math.max(0, body.getBoundingClientRect().top); const was = placesInLine();
    const inSight = [...cards].flatMap(([id, el]) => { const b = el.getBoundingClientRect(), i = was.get(id); return i !== undefined && b.bottom > edge && b.top < window.innerHeight ? [{ id, i, y: b.top, beside: beside(i) }] : []; });
    return () => {
      const now = placesInLine(); const far = (r: { id: string; i: number }) => Math.abs(now.get(r.id)! - r.i);
      const row = inSight.filter((r) => now.has(r.id) && beside(now.get(r.id)!) === r.beside).sort((a, b) => far(a) - far(b) || a.y - b.y)[0];
      if (!row) { if (win) placeRows(windowRows(windowOf())); return; }
      const i = now.get(row.id)!;
      if (win && (i < win.start || i >= win.end)) { const per = Math.ceil((window.innerHeight || 800) / rowH); placeRows(windowRows({ start: Math.max(0, i - per), end: Math.min(strip.length, i + per * 2 + 2) })); }
      const el = cards.get(row.id); if (el?.isConnected) box.scrollTop += (el.getBoundingClientRect().top - row.y) / zoomOf(box);
    };
  };
  root.dispose = () => { unBack(); window.removeEventListener('hashchange', lowSpace); clearTimeout(lowSoon); find?.dispose(); closePane(false); window.removeEventListener('resize', onPaneResize); document.removeEventListener('scroll', onScroll, { capture: true }); window.removeEventListener('resize', onScroll); cancelAnimationFrame(scrollFrame); document.removeEventListener('visibilitychange', onVis); window.removeEventListener('kt:returned', onReturn); cancelAnimationFrame(paintFrame); window.clearTimeout(paintTimer); heldWatch.delete(reheld); off(); offEngine(); offScreen(); window.removeEventListener('keydown', onKey); window.removeEventListener('kt:limits', onLimits); window.clearInterval(tickTimer); tickTimer = 0; };
  return root;
}
/** The next time the scheduler starts, as «HH:MM» (with the weekday when it is not today). */
function nextStart(sch: { start: string; days: number[] }): string | null {
  const [hh, mm] = sch.start.split(':').map(Number); if (!Number.isFinite(hh)) return null;
  const now = new Date();
  for (let d = 0; d < 8; d++) {
    const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, hh, mm || 0);
    if (at <= now) continue; if (sch.days.length && !sch.days.includes(at.getDay())) continue;
    const time = localDigits(`${String(hh).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')}`);
    return d === 0 ? time : `${new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(at)} ${time}`;
  }
  return null;
}
