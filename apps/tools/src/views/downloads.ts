// The downloads: every task as a card — its name, a progress bar, speeds, peers, what is left — with pause,
// resume, play, remove; filters over them (all, active, finished, failed) and the options sheet (filter, sort,
// display, as the reader's Library has it); a search; selecting several for one action; the + for a new one.
import { queuePlaces } from '../video/queue';
import { swipeable } from '../ui/swipe';
import { canBrowse, openBrowser } from '../browser';
import { h, icon, iconButton, toast, openSheet, debounce } from '../ui/dom';
import { t, formatBytes, localDigits, countNum, countLabel } from '../i18n';
import { isStalled, phaseShort, steadyEta, retryLine } from '../downloads/live';
import { getEngine, onEngineChange, displayName, isVideo, platformEngineProblem, retryPlatformEngine, mainFilePath } from '../engine';
import { canShareFiles, shareFiles } from '../ui/shareMany';
import { noteOf, countFinished, autoClean, retryFailed, exportList, importList, stats } from '../downloads/extras';
import type { Task, TaskState } from '../engine/types';
import { navigate } from '../router';
import { getSettings, onSettingsChange } from '../settings';
import { nativePlatform, ktPlugin, clipboardText } from '../native';
import { canArchive, isArchiveName } from '../archiveNames';
import { allCategories, categoryOf, categoryName } from '../downloads/categories';
import { updateSettings } from '../settings';
import { dlPrefs, applyFilters, sortTasks, groupOf, activeFilters, downloadsOptionsSheet, showRoute } from './downloadsOptions';
import { historyOf, sparkline } from './taskspark';
import { torEngineBadge } from './engineInfo';
import { offerUndo } from '../ui/undo';
import { onBack } from '../ui/backstack';
import { plainEngineError, failureOf, retryWhenOnline, type Failure } from '../downloads/errors';
import { nameNodes, setName, nameDir } from '../ui/fileName';
// (undo-redo) Downloads taken off the list with an Undo are only held out of sight until it is over — every kind,
// a video or a .torrent's too, which the trash cannot put back —, then removed for real; Undo shows them again as
// they were (still downloading, if they were). The list's own files are never deleted this way.
const held = new Set<string>(); const heldWatch = new Set<() => void>();
const heldChanged = (): void => heldWatch.forEach((f) => f());
export function removeWithUndo(xs: Task[], label: string): void {
  if (!xs.length) return; const ids = xs.map((x) => x.id); const eng = getEngine();
  const hide = () => { for (const id of ids) held.add(id); heldChanged(); };
  const show = () => { for (const id of ids) held.delete(id); heldChanged(); };
  hide();
  offerUndo(label, show, hide, { commit: async () => { for (const id of ids) { try { await eng.remove(id, false); } catch (er) { held.delete(id); heldChanged(); toast(String((er as Error).message ?? er), 'error'); } } } });
}
/** The add sheet, loaded on the first tap that opens it (it and the video panel are not on the first screen). */
const addSheet = (...a: Parameters<typeof import('./add').addSheet>): void => { void import('./add').then((m) => m.addSheet(...a)); };
const isMedia = (n: string): boolean => /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp|mp3|m4a|flac|ogg|opus|wav|aac)$/i.test(n);

const ACTIVE: TaskState[] = ['queued', 'metadata', 'downloading', 'checking', 'seeding'];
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
      h('button', { type: 'button', class: 'btn text small', onclick: () => { recoveryDismissed = true; recovery.hidden = true; } }, t('dismiss')));
  };
  const fab = h('button', { type: 'button', class: 'fab', 'aria-label': t('addDownload'), 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e: Event) => { const b = e.currentTarget as HTMLElement; void import('./fabMenu').then((m) => m.fabMenu(b)); } }, icon('plus'), h('span', null, t('addDownload')));
  const title = h('div', { class: 'title' }, h('span', null, t('navDownloads')), h('small', { class: 'count' }));
  const phone = !document.documentElement.classList.contains('pc');
  const err = (e: unknown) => toast(String((e as Error).message ?? e), 'error');
  const moreMenu = () => {
    const sh = openSheet(t('navDownloads'), t('close'));
    const row = (ic: string, label: string, fn: () => void) => sh.body.append(h('button', { type: 'button', class: 'dest-row', 'data-act': ic, onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label)));
    // (A phone's bar keeps Search, Options and More beside the title, on one row; the rest come first here. Select is
    // also a long press on a download; the browser is also in «Add a download».)
    if (phone) {
      row('check', t('dlSelect'), () => setSelecting(true));
      if (browseBtn) row('globe', t('browseOpen'), () => openBrowser(''));
      if (screenBtn && !screenBtn.hidden) row('translate', t('scrTitle'), () => navigate('/screen'));
    }
    row('copy', t('pasteDownload'), () => void (async () => { const text = await clipboardText(); if (!text.trim()) { toast(t('clipboardEmpty'), 'error'); return; } addSheet(text.trim()); })());
    // (Slow mode: the downloads held to a gentle speed — a call, a game, a shared connection —, and back.)
    { const slow = !!getSettings().slowMode; row('clock', slow ? t('slowModeOff') : t('slowModeOn'), () => { const st = getSettings(); const was = st.slowMode; const limits = was ? (was.prev ?? { down: 0, up: 0 }) : { down: 512 * 1024, up: 64 * 1024 }; updateSettings({ limits, slowMode: was ? undefined : { prev: st.limits } }); void getEngine().setLimits?.(limits); toast(was ? t('slowModeOff') : t('slowModeOnToast')); }); }
    void import('../downloads/wifishare').then((m) => { if (m.canShareWifi() && tasks.some((x) => x.state === 'done')) row('wifi', t('wifiShareDone'), () => void m.shareWifiSheet(tasks)); });
    row('pause', t('pauseAll'), () => void Promise.all(tasks.filter((x) => ACTIVE.includes(x.state)).map((x) => getEngine().pause(x.id))).catch(err));
    row('play', t('resumeAll'), () => void Promise.all(tasks.filter((x) => x.state === 'paused').map((x) => getEngine().resume(x.id))).catch(err));
    row('trash', t('clearDone'), () => { const xs = tasks.filter((x) => x.state === 'done' || x.state === 'failed'); if (!xs.length) { toast(t('nothingToClear')); return; } removeWithUndo(xs, t('tasksRemoved', { n: countNum(xs.length) })); });
    { const mb = window.kurokawaTools as unknown as { mini?(o: { action: string }): Promise<unknown> } | undefined; if (mb?.mini) row('mini', t('miniOpen'), () => void mb.mini!({ action: 'open' })); }
    row('folder', t('removeMissing'), () => void removeMissing(tasks).catch(err));
    if (tasks.some((x) => x.state === 'failed')) row('refresh', t('retryFailed'), () => void retryFailed(tasks).then((n) => toast(t('retriedN', { n: countNum(n) }))).catch(err));
    row('upload', t('exportList'), () => void exportListFile(tasks));
    row('download', t('importList'), () => importListSheet(tasks));
    row('chart', t('dlStats'), () => statsSheet(tasks));
    row('history', t('trashTitle'), () => void import('./trash').then((m) => m.trashSheet()));
    if (getSettings().addons.includes('debrid')) row('cloud', t('cloud'), () => void import('./cloud').then((m) => m.cloudSheet()));
    row('bell', t('autoMgrTitle'), () => void import('./autoManager').then((m) => m.openAutoManager()));
    row('settings', t('settings'), () => navigate('/settings'));
  };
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
  actions.prepend(iconButton('search', t('search'), () => { searchRow.hidden = !searchRow.hidden; if (!searchRow.hidden) searchIn.focus(); else { searchIn.value = ''; query = ''; draw(); } }), optBtn, ...(phone ? [] : [iconButton('check', t('dlSelect'), () => setSelecting(!selecting))]));
  const selectBar = h('div', { class: 'select-bar', hidden: true });
  // The status bar, as Prism's: total speeds, active · queued, the next scheduled start, the limiter at a tap, free space.
  const statusBar = h('footer', { class: 'dl-status', 'aria-live': 'off' }); let free = -1; let freeAt = 0;
  const drawStatus = () => {
    const s = getSettings(); const down = tasks.reduce((a, x) => a + (x.downSpeed || 0), 0); const up = tasks.reduce((a, x) => a + (x.upSpeed || 0), 0);
    const act = tasks.filter((x) => x.state === 'downloading' || x.state === 'metadata' || x.state === 'checking').length; const queued = tasks.filter((x) => x.state === 'queued').length;
    const next = s.schedule.enabled ? nextStart(s.schedule) : null;
    const lim = s.limits.down;
    statusBar.replaceChildren(...[
      h('span', { class: 'sb down', title: t('sbTotalDown') }, icon('download'), h('b', { dir: 'ltr' }, t('perSecond', { n: formatBytes(down) }))),
      up ? h('span', { class: 'sb', title: t('sbTotalUp') }, h('span', { class: 'sb-up' }, '↑'), h('b', { dir: 'ltr' }, t('perSecond', { n: formatBytes(up) }))) : null,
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
  const root = h('div', { class: 'view downloads-view' }, h('header', { class: 'topbar' }, title, actions), h('div', { class: 'body' }, note, recovery, searchRow, chips, statusBar, empty, list), selectBar, fab) as HTMLElement & { dispose?: () => void };
  // (A computer with the room for it: a download's details in a pane beside the list — the list stays where it was;
  // Esc or «Close» shuts it. A narrow window, a phone: the details' own page, as before.)
  const pane = h('aside', { class: 'dl-pane', hidden: true, 'aria-label': t('details') });
  root.append(pane);
  let paneId = ''; let paneView: (HTMLElement & { dispose?: () => void }) | null = null; let unPane: (() => void) | null = null;
  const splitFits = () => document.documentElement.classList.contains('pc') && root.getBoundingClientRect().width >= 1000;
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
  const drawChips = () => {
    const cats = allCategories().filter((c) => tasks.some((x) => catOf(x).id === c.id));
    // (Each with how many it holds; one with none is left out — unless it is the one chosen.)
    chips.replaceChildren(...FILTERS.map(([k, label]) => [k, label, tasks.filter((x) => inFilter(x, k)).length] as const).filter(([k, , n]) => n || k === 'all' || k === current).map(([k, label, n]) => h('button', { type: 'button', class: 'chip' + (current === k ? ' on' : ''), 'aria-pressed': String(current === k), onclick: () => { current = k; navigate(`/${k === 'all' ? '' : `?f=${k}`}`, true); draw(); } }, label, h('small', { class: 'chip-n' }, localDigits(n)))),
      ...(cats.length > 1 ? [h('span', { class: 'chip-sep' }), ...cats.map((c) => h('button', { type: 'button', class: 'chip' + (cat === c.id ? ' on' : ''), onclick: () => { cat = cat === c.id ? '' : c.id; draw(); } }, icon(c.icon), categoryName(c)))] : []),
      h('button', { type: 'button', class: 'chip sort-chip', onclick: () => downloadsOptionsSheet(tasks, draw, 'sort') }, icon('sort'), t((({ queue: 'sortQueue', progress: 'sortProgress', speed: 'sortSpeed', eta: 'sortEta' } as Record<string, string>)[getSettings().sort] ?? `sort_${getSettings().sort}`) as 'sort_added')));
  };
  const shown = () => {
    const list = tasks.filter((x) => inFilter(x, current) && (!cat || catOf(x).id === cat));
    return sortTasks(applyFilters(list, query));
  };
  const cards = new Map<string, HTMLElement>(); const heads = new Map<string, HTMLElement>();
  // (The window over a long list: the rows from `start` to `end`, a few screens around what is seen.)
  const WINDOW_MIN = 300; let rowH = 76; let win: { start: number; end: number } | null = null;
  const topPad = h('div', { class: 'task-pad', 'aria-hidden': 'true' }); const bottomPad = h('div', { class: 'task-pad', 'aria-hidden': 'true' });
  const windowOf = (n: number): { start: number; end: number } => {
    const top = list.getBoundingClientRect().top; const view = window.innerHeight || 800; const per = Math.ceil(view / rowH);
    const first = Math.max(0, Math.floor(-top / rowH)); const start = Math.max(0, Math.min(n - 1, first - per)); return { start, end: Math.min(n, first + per * 2 + 2) };
  };
  const measureRows = () => { const cs = [...list.querySelectorAll<HTMLElement>(':scope > .task-card')]; if (cs.length < 2) return; const a = cs[0].getBoundingClientRect().top, b = cs[cs.length - 1].getBoundingClientRect().top; const hgt = (b - a) / (cs.length - 1); if (hgt > 20 && Math.abs(hgt - rowH) > 1) rowH = hgt; };
  let scrollFrame = 0;
  // (Scrolled: only the window moved over the list as last drawn — not the whole draw, which filters, sorts and counts
  // every task: a frame of a fling over 2,000 rows cost that much each time.)
  let lastVis: Task[] = [];
  const onScroll = () => { if (!win || scrollFrame || !root.isConnected) return; scrollFrame = requestAnimationFrame(() => { scrollFrame = 0; if (!win) return; const r = windowOf(lastVis.length); if (Math.abs(r.start - win.start) >= 4 || Math.abs(r.end - win.end) >= 4) placeRows(windowRows(lastVis)); }); };
  const windowRows = (vis: Task[]): HTMLElement[] => {
    const r = windowOf(vis.length); win = r;
    topPad.style.height = `${Math.max(0, r.start * rowH - 10)}px`; bottomPad.style.height = `${Math.max(0, (vis.length - r.end) * rowH - 10)}px`;
    return [...(r.start > 0 ? [topPad] : []), ...vis.slice(r.start, r.end).map((x) => cardFor(x)), ...(r.end < vis.length ? [bottomPad] : [])];
  };
  const placeRows = (nodes: HTMLElement[]) => {
    const keep = new Set(nodes);
    for (const [id, el] of cards) if (!keep.has(el)) { el.remove(); cards.delete(id); }
    for (const pad of [topPad, bottomPad]) if (!keep.has(pad)) pad.remove();
    if (win) measureRows();
    for (const [k, el] of heads) if (!keep.has(el)) { el.remove(); heads.delete(k); }
    nodes.forEach((el, i) => { if (list.children[i] !== el) list.insertBefore(el, list.children[i] ?? null); });
    // (Rows brought in by a scroll while choosing: their marks as chosen.)
    if (selecting) for (const [id, el] of cards) { const on = picked.has(id); if (el.classList.contains('picked') !== on) { el.classList.toggle('picked', on); const cb = el.querySelector<HTMLInputElement>('.task-pick'); if (cb) cb.checked = on; } }
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true }); window.addEventListener('resize', onScroll);
  let places = new Map<string, number>();
  const draw = () => {
    places = queuePlaces(tasks);
    drawChips(); drawRecovery();
    const P = dlPrefs(); const vis = shown(); lastVis = vis;
    optBtn.dataset.n = String(activeFilters(P));
    list.className = `task-list look-${P.look}`;
    (title.querySelector('.count') as HTMLElement).textContent = tasks.length ? (vis.length !== tasks.length ? t('dlCountOf', { n: localDigits(vis.length), all: countNum(tasks.length) }) : countLabel(tasks.length)) : '';
    empty.hidden = tasks.length > 0;
    for (const id of [...picked]) if (!tasks.some((x) => x.id === id)) picked.delete(id);
    // The order of the list: under each group's heading when grouped (groups in the order they first come).
    const nodes: HTMLElement[] = [];
    // (A long list — more than WINDOW_MIN, not grouped — keeps in the page only the rows near the screen, with spacers
    // standing for the rest: 2,000 finished downloads are a screenful of rows, not 56,000 nodes. Selection, search,
    // filters, sort and Undo work on the data, so they see every row; the rows come back as they are scrolled to.)
    if (P.group === 'none' && vis.length > WINDOW_MIN) {
      nodes.push(...windowRows(vis));
    } else if (P.group === 'none') { win = null; nodes.push(...vis.map((x) => cardFor(x))); }
    else {
      const groups = new Map<string, { label: string; items: Task[] }>();
      for (const x of vis) { const g = groupOf(x, P.group)!; const e = groups.get(g.key) ?? groups.set(g.key, { label: g.label, items: [] }).get(g.key)!; e.items.push(x); }
      for (const [key, g] of groups) {
        let hd = heads.get(key); if (!hd) { hd = h('h3', { class: 'task-group' }); heads.set(key, hd); }
        // (By show, as Harbor has it: the cover, the title — a way to the show's page —, its episodes in order, their size.)
        const m = g.items[0].meta; const go = P.group === 'show' ? showRoute(m) : null;
        if (go) { g.items.sort((a, b) => (a.meta?.season ?? 0) - (b.meta?.season ?? 0) || (a.meta?.episode ?? 0) - (b.meta?.episode ?? 0)); hd.className = 'task-group show-group'; hd.replaceChildren(m?.cover ? h('img', { src: m.cover, alt: '', loading: 'lazy' }) : h('span', { class: 'sg-noimg' }, icon('film')), h('button', { type: 'button', class: 'grow sg-go', title: t('dlGoToShow'), onclick: () => navigate(go) }, h('span', { class: 'sg-title', dir: 'auto' }, g.label), h('small', null, [m?.anilistId || m?.season !== undefined ? t('dlShowEps', { n: localDigits(g.items.length) }) : '', formatBytes(g.items.reduce((a, x) => a + (x.done || 0), 0))].filter(Boolean).join(' · ')))); }
        else { hd.className = 'task-group'; hd.replaceChildren(h('span', null, g.label), h('small', null, localDigits(g.items.length))); }
        nodes.push(hd, ...g.items.map((x) => cardFor(x)));
      }
    }
    placeRows(nodes);
    if (!vis.length && tasks.length) list.append(h('p', { class: 'empty small' }, t('noResults')));
    else list.querySelector(':scope > p.empty')?.remove();
    drawSelectBar(); drawStatus(); tickIfWaiting();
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
      ...(links ? [iconButton('copy', t('copyLink'), () => void navigator.clipboard?.writeText(links).then(() => toast(t('copied'))))] : []),
      iconButton('trash', t('removeTask'), () => removeSheet(sel, () => setSelecting(false))));
  };
  const bar = (x: Task) => (x.total > 0 ? Math.min(100, (x.done / x.total) * 100) : 0);
  // (A computer lays the line's sizes, speed and time left out in columns: each such part named for the CSS.)
  const kinds = new Map<string, string>(); const k = (s: string, n: string) => (kinds.set(s, n), s);
  const line2 = (x: Task): string[] => {
    // (A failure says its reason first — on a phone the line is cut at its end, where the reason was —; one waiting to ask
    // the server again says why and counts down to it.)
    const show = dlPrefs().show; const fail = x.state === 'failed' ? failureOf(x.error) : null; const wait = retryLine(x, fmtEta);
    const parts: string[] = [fail ? fail.text : wait ?? (x.heldBy === 'metered' ? t('heldMetered') : x.heldBy === 'battery' ? t('heldBattery') : stateLabel(x.state))];
    if (!show.size) { /* sizes hidden */ } else if (x.total > 0) parts.push(k(t('bytesOf', { done: formatBytes(x.done), total: formatBytes(x.total) }), 'sz')); else if (x.done) parts.push(formatBytes(x.done));
    if (x.state === 'downloading' || x.state === 'metadata') { if (x.downSpeed && show.speed) parts.push(k(t('speedDown', { s: t('perSecond', { n: formatBytes(x.downSpeed) }) }), 'sp')); const eta = steadyEta(x); if (eta !== undefined && show.eta && !wait) parts.push(k(t('etaLeft', { t: fmtEta(eta) }), 'eta')); }
    if ((x.kind === 'video' || x.meta?.hls) && (x.state === 'downloading' || x.state === 'metadata')) { const m = x.meta ?? {}; if (m.frags) parts.push(t('hlsPieces', { i: localDigits(String(m.frag ?? 0)), n: localDigits(String(m.frags)) })); if (m.phase) parts.push(phaseShort(m.phase)); }
    if (x.state === 'downloading' && isStalled(x)) parts.push(t('stalled'));
    // (A waiting video's place first after its state: on a phone the line is cut at its end.)
    { const n = places.get(x.id); if (n) parts.splice(1, 0, t('vQueuedAt', { n: localDigits(n) })); }
    if (x.kind === 'torrent' && x.state === 'downloading' && x.readyFile !== undefined && x.readyFile >= 0) parts.push(`▶ ${t('readyToPlay')}`);
    if (x.meta?.dhtFallback && x.state === 'downloading' && !x.peers && !x.seeds) parts.push(t('dhtAsked'));
    if (x.state === 'seeding' && x.upSpeed) parts.push(k(t('speedUp', { s: t('perSecond', { n: formatBytes(x.upSpeed) }) }), 'sp'));
    if (show.peers && x.kind === 'torrent' && (x.peers !== undefined || x.seeds !== undefined) && x.state !== 'done') parts.push(t('peersSeeds', { peers: localDigits(x.peers ?? 0), seeds: localDigits(x.seeds ?? 0) }));
    { const b = torEngineBadge(x); if (b) parts.push(b); }   // (stage M3: debuggable builds only)
    if (x.state === 'failed' && x.error && !fail) parts.push(plainEngineError(x.error) ?? x.error);
    { const n = noteOf(x.id); if (n) parts.push(`✎ ${n}`); }
    return parts;
  };
  // (D4b: each part of the line kept whole — the state, the sizes, the speed are never cut or eaten by an ellipsis; when
  // they do not fit on one line the line wraps between parts. The first part of a failure — its reason — may wrap itself.)
  const fillLine = (el: HTMLElement, x: Task) => {
    const parts = line2(x); const why = x.state === 'failed' || el.closest('.waiting') !== null;
    el.replaceChildren(...parts.flatMap((p, i) => [...(i ? [h('span', { class: 'sep' }, ' · ')] : []), h('span', { class: (i === 0 && why) || p.length > 28 ? 'lp why' : 'lp', 'data-k': i ? kinds.get(p) ?? 'x' : 'st' }, p)]));
  };
  const card = (x: Task): HTMLElement => {
    const el = h('article', { class: `task-card state-${x.state}` + (x.id === paneId ? ' in-pane' : ''), dataset: { id: x.id } },
      h('input', { type: 'checkbox', class: 'task-pick', 'aria-label': t('dlSelect'), onclick: (e: Event) => { e.stopPropagation(); pick(tasks.find((y) => y.id === x.id) ?? x); } }),
      h('button', { type: 'button', class: 'task-main', onclick: () => { if (selecting) pick(tasks.find((y) => y.id === x.id) ?? x); else openTask(x.id); },
        oncontextmenu: (e: Event) => { e.preventDefault(); const cur = tasks.find((y) => y.id === x.id) ?? x; // (A computer's right-click: its menu at the pointer; a phone's long press: choosing.)
          if (document.documentElement.classList.contains('pc') && !selecting) { taskMenu(cur, e); return; } if (!selecting) setSelecting(true); pick(cur); } },
        h('span', { class: 'task-kind' }, icon(x.kind === 'torrent' ? 'magnet' : catOf(x).icon)),
        h('span', { class: 'task-text' }, h('span', { class: 'task-name', dir: nameDir(displayName(x)) }, ...nameNodes(displayName(x))), h('span', { class: 'task-line' }), h('span', { class: 'task-bar' }, h('i')))),
      h('span', { class: 'task-actions' }));
    // (A phone: swiped to the right, its first action — pause, resume, retry —; to the left, removed (asked first).)
    swipeable(el, () => { const cur = tasks.find((y) => y.id === x.id) ?? x; const eng = getEngine();
      const right = ACTIVE.includes(cur.state) && eng.can.pause ? { label: t('pause'), icon: 'pause', run: () => void eng.pause(cur.id).catch((er) => toast(String(er.message ?? er), 'error')) }
        : cur.state === 'paused' || cur.state === 'failed' ? { label: t(cur.state === 'failed' ? 'retry' : cur.heldBy ? 'downloadNow' : 'resume'), icon: cur.state === 'failed' ? 'refresh' : 'play', run: () => void eng.resume(cur.id, !!cur.heldBy).catch((er) => toast(String(er.message ?? er), 'error')) } : null;
      return { right, left: { label: t('removeTask'), icon: 'trash', run: () => removeSheet([cur]) } }; }, icon, () => !selecting);
    update(el, x); return el;
  };
  // (Keyed rows, each redrawn only when what it shows changed: a progress push of a long list touches the few rows that
  // moved, not every row's text and buttons — tests/rowpatch.cjs measures a list of 200 with 5 under way.)
  const seen = new WeakMap<HTMLElement, { key: string; acts: string }>();
  const rowKey = (x: Task): string => { const m = x.meta ?? {}; const P = dlPrefs(); return [x.state, x.done, x.total, x.downSpeed, x.upSpeed, x.eta, displayName(x), x.error, x.heldBy, x.peers, x.seeds, x.readyFile, m.phase, m.frag, m.frags, m.dhtFallback, noteOf(x.id), places.get(x.id), x.state === 'downloading' && isStalled(x), JSON.stringify(P.show), P.look, x.retryAt ? Math.ceil((x.retryAt - Date.now()) / 1000) : 0, x.retryWhy, Math.round((steadyEta(x) ?? -1) / 5)].join('|'); };
  const update = (el: HTMLElement, x: Task) => {
    const key = rowKey(x); const was = seen.get(el); if (was && was.key === key) return;
    const fail = x.state === 'failed' ? failureOf(x.error) : null; const actsKey = `${x.state}|${x.heldBy ?? ''}|${displayName(x)}|${x.files?.length ?? 0}|${fail?.step ?? ''}`;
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
    if (ACTIVE.includes(x.state) && eng.can.pause) acts.append(iconButton('pause', t('pause'), (e) => { e.stopPropagation(); void eng.pause(x.id).catch((er) => toast(String(er.message ?? er), 'error')); }));
    if (x.state === 'paused') acts.append(iconButton('play', t(x.heldBy ? 'downloadNow' : 'resume'), (e) => { e.stopPropagation(); void eng.resume(x.id, !!x.heldBy).catch((er) => toast(String(er.message ?? er), 'error')); }));
    if (x.state === 'failed') acts.append(iconButton('refresh', t('retry'), (e) => { e.stopPropagation(); void eng.resume(x.id).catch(() => eng.remove(x.id, false).then(() => eng.add({ source: x.source, dir: x.dir, name: x.name, meta: x.meta }))).catch((er) => toast(String(er.message ?? er), 'error')); }));
    // (The step that helps this failure, on the card itself: a new link — the bytes here kept —, another folder, the page.)
    if (x.state === 'failed' && fail) { const b = nextStep(x, fail); if (b) acts.append(b); }
    if (x.state === 'done' && isVideo(displayName(x))) acts.append(iconButton('play', t('play'), (e) => { e.stopPropagation(); void import('./player').then((m) => m.playTaskFile(x, x.files.find((f) => isVideo(f.path))?.index ?? 0)).catch((er) => toast(String(er.message ?? er), 'error')); }));
    // (Done: a video or a sound plays in the app; anything else opens in the system's viewer.)
    else if (x.state === 'done' && eng.open) { const media = x.files.some((f) => f.priority > 0 && isMedia(f.path)) || isMedia(x.name); acts.append(iconButton(media ? 'play' : 'external', t(media ? 'play' : 'open'), (e) => { e.stopPropagation(); if (media) { void import('./player').then((m) => m.playTaskFile(x, x.files.find((f) => f.priority > 0 && isMedia(f.path))?.index ?? 0)).catch((er) => toast(String((er as Error).message ?? er), 'error')); return; } void eng.open!(x.id).catch((er) => toast(String(er.message ?? er) === 'notFound' ? t('fileGone') : String(er.message ?? er), 'error')); })); }
    acts.append(iconButton('more', t('more'), (e) => { e.stopPropagation(); taskMenu(tasks.find((y) => y.id === x.id) ?? x, e); }));
  };
  const nextStep = (x: Task, f: Failure): HTMLElement | null => {
    const eng = getEngine(); const mark = (b: HTMLElement, act: string) => { b.dataset.act = act; return b; };
    if (f.step === 'newUrl' && x.kind === 'http' && eng.setUrl) return mark(iconButton('link', t('newLinkShort'), (e) => { e.stopPropagation(); newUrlSheet(tasks.find((y) => y.id === x.id) ?? x); }), 'newUrl');
    if (f.step === 'chooseFolder') return mark(iconButton('folder', t('pickFolderShort'), (e) => { e.stopPropagation(); void intoAnotherFolder(tasks.find((y) => y.id === x.id) ?? x); }), 'chooseFolder');
    if (f.step === 'browser' && x.source.url && canBrowse()) return mark(iconButton('globe', t('openInBrowser'), (e) => { e.stopPropagation(); openBrowser(x.source.url!); }), 'browser');
    return null;
  };
  // (A card counting down to its next try is redrawn each second while there is one; the clock stops with the last.)
  let tickTimer = 0;
  const tickIfWaiting = () => { const any = tasks.some((x) => x.state === 'downloading' && (x.retryAt ?? 0) > Date.now()); if (any && !tickTimer) tickTimer = window.setInterval(() => { if (!root.isConnected) return; if (!tasks.some((x) => x.state === 'downloading' && (x.retryAt ?? 0) > Date.now() - 1000)) { window.clearInterval(tickTimer); tickTimer = 0; } draw(); }, 1000); };
  const taskMenu = (x: Task, at?: Event) => openTaskMenu(x, at, { details: () => openTask(x.id) });
  let cleaned = false; const got = (ts: Task[]) => { raw = ts; tasks = ts.filter((x) => !held.has(x.id)); countFinished(ts); if (ts.some((x) => (x.meta?.megaKey || x.meta?.gdrive) && (x.state === 'failed' || x.state === 'done'))) void import('../downloads/cloud').then((c) => c.watch(getEngine(), ts)); if (!cleaned && ts.length) { cleaned = true; void autoClean(ts).then((n) => { if (n) toast(t('autoCleaned', { n: countNum(n) })); }); } paintSoon(); };
  // (Pushes come several times a second with downloads under way: the list is drawn at most once a frame and four
  // times a second — text nobody reads faster —, and not at all while the page is hidden: the latest list is kept and
  // drawn when it is shown again. The first list, and a change of what is shown (a task added, gone, its state), at once.)
  let paintAt = 0; let paintFrame = 0; let paintTimer = 0; let lastShape = '';
  const shape = () => tasks.map((x) => `${x.id}:${x.state}`).join(',');
  const paintNow = () => { paintFrame = 0; window.clearTimeout(paintTimer); paintTimer = 0; paintAt = performance.now(); lastShape = shape(); draw(); };
  const paintSoon = () => {
    if (document.visibilityState === 'hidden') return;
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
    const el = e.target as HTMLElement; if (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) { if (e.key === 'Escape' && el === searchIn) { searchIn.value = ''; query = ''; searchRow.hidden = true; draw(); } return; }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); searchRow.hidden = false; searchIn.focus(); }
    else if (mod && e.key.toLowerCase() === 'a') { e.preventDefault(); if (!selecting) setSelecting(true); for (const x of shown()) picked.add(x.id); draw(); }
    else if (e.key === 'Escape' && selecting) { e.preventDefault(); setSelecting(false); }
    // (A computer: Delete on the download that has the focus — removed after the same question as its menu's «Remove».)
    else if (e.key === 'Delete' && !selecting && !mod && el.closest('.task-card')) { const id = (el.closest('.task-card') as HTMLElement).dataset.id; const x = tasks.find((y) => y.id === id); if (x) { e.preventDefault(); removeSheet([x]); } }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && selecting && picked.size) { e.preventDefault(); const xs = tasks.filter((x) => picked.has(x.id)); setSelecting(false); removeWithUndo(xs, t('tasksRemoved', { n: countNum(xs.length) })); }
    else if (e.key === ' ' && selecting && picked.size) { e.preventDefault(); const eng = getEngine(); void Promise.all(tasks.filter((x) => picked.has(x.id)).map((x) => (x.state === 'paused' || x.state === 'failed' ? eng.resume(x.id) : ACTIVE.includes(x.state) ? eng.pause(x.id) : Promise.resolve()))); }
  };
  window.addEventListener('keydown', onKey);
  // (Back: out of the selection first, then the search closed — before the app is left.)
  const unBack = onBack(() => { if (!root.isConnected) return false; if (selecting) setSelecting(false); else if (!searchRow.hidden) { searchIn.value = ''; query = ''; searchRow.hidden = true; draw(); } else return false; return true; }, 'selection');
  root.dispose = () => { unBack(); closePane(false); window.removeEventListener('resize', onPaneResize); document.removeEventListener('scroll', onScroll, { capture: true }); window.removeEventListener('resize', onScroll); cancelAnimationFrame(scrollFrame); document.removeEventListener('visibilitychange', onVis); cancelAnimationFrame(paintFrame); window.clearTimeout(paintTimer); heldWatch.delete(reheld); off(); offEngine(); offScreen(); window.removeEventListener('keydown', onKey); window.removeEventListener('kt:limits', onLimits); window.clearInterval(tickTimer); tickTimer = 0; };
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

/** A fresh link for a download whose link ran out: the same file, gone on from where it stopped. */
/** A download's own menu (its row's ⋮, a computer's right-click, and the ⋮ of its page, DL1-A): `o.details` adds
 *  «Details» (not on the page itself); `o.leave` runs after it is removed (the page closed). */
export function openTaskMenu(x: Task, at?: Event, o: { details?: () => void; leave?: () => void } = {}): void {
  const sh = openSheet(displayName(x), t('close'), { at });
  const eng = getEngine();
  const row = (ic: string, label: string, fn: () => void) => sh.body.append(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label)));
  if (o.details) row('info', t('details'), o.details);
  { const go = showRoute(x.meta); if (go) row('tv', t('dlGoToShow'), () => navigate(go)); }
  if (x.state === 'done' && eng.open) { row('external', t('open'), () => void eng.open!(x.id).catch((er) => toast(String(er.message ?? er) === 'notFound' ? t('fileGone') : String(er.message ?? er), 'error'))); row('folder', t('showInFolder'), () => void import('./folder').then((m) => m.showInFolder(x))); if (canShareFiles() && mainFilePath(x)) row('share', t('share'), () => void shareFiles([mainFilePath(x)]).catch((er) => toast(String(er.message ?? er), 'error'))); if (eng.rename) row('pen', t('rename'), () => void import('./folder').then((m) => m.renameSheet(x))); }
  if (x.state === 'done' && x.kind !== 'torrent' && canArchive() && isArchiveName(displayName(x)) && x.dir && !x.dir.startsWith('content:')) row('archive', t('extract'), async () => { if (!getSettings().addons.includes('archives')) { const { needAddon } = await import('../addons/need'); if (!(await needAddon('archives', t('addonWhyArchives')))) return; } void import('./extract').then((m) => m.extractSheet(`${x.dir.replace(/[\\/]$/, '')}/${x.name}`)); });
  if (x.state === 'done' && x.kind !== 'torrent' && canArchive() && isArchiveName(displayName(x)) && x.dir && !x.dir.startsWith('content:')) row('folder', t('archiveBrowse'), () => void import('./archiveBrowse').then((m) => m.browseArchive(`${x.dir.replace(/[\\/]$/, '')}/${x.name}`)));
  // (An app among what came — a plain download, or a torrent's files —: installed from here; several, one row each.)
  if (x.state === 'done' && x.dir && !x.dir.startsWith('content:')) {
    const base = x.dir.replace(/[\\/]$/, '');
    const apps = x.kind === 'torrent' ? x.files.filter((f) => /\.(apk|apks|xapk|apkm)$/i.test(f.path)).map((f) => ({ path: `${base}/${f.path}`, name: f.path.split('/').pop() ?? f.path })) : /\.(apk|apks|xapk|apkm)$/i.test(displayName(x)) ? [{ path: `${base}/${displayName(x)}`, name: displayName(x) }] : [];
    if (apps.length) void import('./apk').then((m) => { if (!m.canInstallApps()) return; const at = sh.body.children[1] ?? null; for (const a of apps.slice(0, 8)) sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.installSheet(a.path); } }, icon('apps'), h('span', { class: 'name' }, apps.length > 1 ? `${t('installApp')} · ${a.name}` : t('installApp'))), at); });
  }
  // (An iOS app among what came: looked into, and handed to the iPhone's installer.)
  if (x.state === 'done' && (x.kind !== 'torrent' ? /\.ipa$/i.test(displayName(x)) : x.files.some((f) => /\.ipa$/i.test(f.path)))) {
    const f = x.kind === 'torrent' ? x.files.find((g) => /\.ipa$/i.test(g.path)) : undefined; const rel = f ? f.path : displayName(x);
    row('apps', t('ipaTitle'), () => void (async () => {
      let file: Blob | undefined;
      try { if (x.dir && !x.dir.startsWith('content:')) { const { localFileUrl } = await import('../player/files'); const { localPathOf } = await import('../engine/localPath'); const lp = f ? localPathOf(x, f.index) : `${x.dir.replace(/[\\/]$/, '')}/${rel}`; const u = lp ? await localFileUrl(lp) : null; if (u) file = await (await fetch(u)).blob(); } } catch { /* the link alone */ }
      const m = await import('./ipa'); await m.ipaSheet({ file, url: x.source.url, name: rel.split('/').pop() });
    })());
  }
  if (x.state === 'done' && x.dir && !x.dir.startsWith('content:') && x.kind !== 'torrent') { const fp = `${x.dir.replace(/[\\/]$/, '')}/${displayName(x)}`; void import('./convert').then((m) => { const k = m.kindOf(displayName(x)); const at = sh.body.children[2] ?? null; if (m.canConvert() && k) { sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.convertSheet(fp, 'convert'); } }, icon('convert'), h('span', { class: 'name' }, t('convertTitle'))), at); if (k !== 'image' || true) sh.body.insertBefore(h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); void m.convertSheet(fp, 'shrink'); } }, icon('archive'), h('span', { class: 'name' }, t('shrinkTitle'))), at); } }); row('check', t('verifyTitle'), () => void import('../downloads/prism').then((m) => m.verifySheet(fp))); }
  if (x.source.magnet) row('copy', t('copyMagnet'), () => void navigator.clipboard?.writeText(x.source.magnet!).then(() => toast(t('copied'))));
  if (x.source.url) row('copy', t('copyLink'), () => void navigator.clipboard?.writeText(x.source.url!).then(() => toast(t('copied'))));
  if (eng.move && (x.state === 'queued' || x.state === 'paused' || (x.state === 'downloading' && eng.id === 'native'))) {
    // (undo-redo) Moving in the queue shows the list in queue order; that change of sort is said, with an Undo that puts the
    // sort back as it was. (The move itself is not offered back: the engine's queue may hold more than the list shows,
    // so the step back could not be promised exact — the arrows here are its way back.)
    const mv = (how: -2 | -1 | 1 | 2) => () => { const st = getSettings(); if (st.sort !== 'queue') { const was = { sort: st.sort, dl: { ...dlPrefs() } }; const toQueue = () => updateSettings({ sort: 'queue', dl: { ...was.dl, desc: false } }); toQueue(); offerUndo(t('sortedQueue'), () => updateSettings({ sort: was.sort, dl: { ...was.dl } }), toQueue); } void eng.move!(x.id, how).catch((er) => toast(String(er.message ?? er), 'error')); };
    sh.body.append(h('div', { class: 'move-row' }, h('span', { class: 'grow' }, t('queuePlace')), iconButton('top', t('moveTop'), mv(-2)), iconButton('up', t('moveUp'), mv(-1)), iconButton('down', t('moveDown'), mv(1)), iconButton('bottom', t('moveBottom'), mv(2))));
  }
  if (x.kind === 'http' && x.state === 'failed' && x.source.url) void import('../browser').then((m) => { if (m.canBrowse()) row('globe', t('openInBrowser'), () => m.openBrowser(x.source.url!)); });
  if (x.kind === 'http' && x.state !== 'done' && eng.setUrl) row('link', t('newUrl'), () => newUrlSheet(x));
  if ((x.kind === 'http' && x.source.url) || (x.kind === 'torrent' && x.source.magnet)) { if (x.state === 'done' || x.state === 'failed' || x.state === 'seeding') row('refresh', t('redownload'), () => { if (!confirm(t('confirmRedownload', { name: displayName(x) }))) return; void (async () => { await eng.remove(x.id, true); await eng.add({ source: x.source, dir: x.dir, name: x.kind === 'http' ? displayName(x) : undefined, meta: x.meta }); toast(t('taskAdded', { name: displayName(x) })); })().catch((er) => toast(String(er.message ?? er), 'error')); }); }
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal danger', onclick: () => { sh.close(); removeSheet([x], o.leave); } }, icon('trash'), t('removeTask')));
}
export function newUrlSheet(x: Task): void {
  const sh = openSheet(t('newUrl'), t('close'));
  const input = h('input', { type: 'url', dir: 'ltr', class: 'wide-input', value: '', placeholder: x.source.url ?? 'https://', autocomplete: 'off' }) as HTMLInputElement;
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('link'), t('newUrlSet')) as HTMLButtonElement;
  go.addEventListener('click', () => {
    const v = input.value.trim(); if (!/^https?:\/\/\S+$/i.test(v)) { toast(t('invalidLink'), 'error'); input.focus(); return; }
    go.disabled = true; void getEngine().setUrl!(x.id, v).then(() => { toast(t('newUrlSet')); sh.close(); }).catch((e) => { go.disabled = false; toast(String((e as Error).message ?? e), 'error'); });
  });
  sh.body.append(h('p', { class: 'hint' }, t('newUrlHint')), input); sh.actions.append(go);
  setTimeout(() => input.focus(), 50);
}
/** A download whose folder cannot be written (gone, no longer allowed, full): a folder picked, and the download begun
 *  there — what was in the old place is deleted with it (it cannot go on from there). */
export async function intoAnotherFolder(x: Task): Promise<void> {
  let d: string | null = null;
  try { if (window.kurokawaTools?.pickDir) d = await window.kurokawaTools.pickDir(); else if (ktPlugin()) d = (await ktPlugin()!.pickDir()).dir; } catch (e) { toast(String((e as Error).message ?? e), 'error'); return; }
  if (!d) return; const eng = getEngine();
  try { await eng.remove(x.id, true).catch(() => eng.remove(x.id, false)); await eng.add({ source: x.source, dir: d, name: x.kind === 'http' ? displayName(x) : undefined, meta: x.meta }); toast(t('movedToFolder', { folder: d.split(/[\\/]/).filter(Boolean).pop() ?? d })); }
  catch (e) { toast(String((e as Error).message ?? e), 'error'); }
}
/** Prism's «remove the ones whose files are gone»: finished downloads whose file was deleted outside the app. */
async function removeMissing(ts: Task[]): Promise<void> {
  const { existing } = await import('../downloads/net'); const M = await import('../downloads/missing');
  const done = ts.filter((x) => (x.state === 'done' || x.state === 'seeding') && x.dir && !x.dir.startsWith('content:'));
  const lists = done.map((x) => M.presencePaths(x, x.kind === 'torrent' ? x.name : displayName(x))); const paths = lists.flat();
  const there = paths.length ? await existing(paths) : [];
  if (!there) { toast(t('notHere'), 'error'); return; }
  const goneAt = M.goneOf(lists, there); const gone = done.filter((_, i) => goneAt[i]);
  if (!gone.length) { toast(t('noneMissing')); return; }
  removeWithUndo(gone, t('removedMissing', { n: countNum(gone.length) }));
}


/** Removing downloads, as Flud asks it: from the list only, or — the box ticked — their files deleted from the
 *  device too (what is half-downloaded as well). */
export function removeSheet(tasks: Task[], done?: () => void): void {
  if (!tasks.length) return; const eng = getEngine();
  const sh = openSheet(tasks.length === 1 ? t('removeTask') : t('removeTasksN', { n: localDigits(tasks.length) }), t('close'), { stack: true });
  const canDelete = eng.id !== 'aria2' || !getSettings().aria2.use;
  const box = h('input', { type: 'checkbox', checked: false, disabled: !canDelete }) as HTMLInputElement;
  sh.body.append(h('p', { dir: 'auto' }, tasks.length === 1 ? displayName(tasks[0]) : t('removeTasksAsk', { n: localDigits(tasks.length) })),
    h('label', { class: 'row switch-row remove-files' }, h('span', null, t('deleteFromDevice'), h('small', { class: 'src' }, t('deleteFromDeviceHint'))), box));
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: async () => {
    sh.close(); let n = 0;
    // (undo-redo) From the list only: held with an Undo. With the files deleted: for good — there is no Undo for that.
    if (!box.checked) { removeWithUndo(tasks, t('tasksRemoved', { n: countNum(tasks.length) })); done?.(); return; }
    for (const x of tasks) { try { await eng.remove(x.id, box.checked); n++; } catch (er) { toast(String((er as Error).message ?? er), 'error'); } }
    toast(box.checked ? t('removedWithFiles', { n: localDigits(n) }) : t('tasksRemoved', { n: countNum(n) })); done?.();
  } }, icon('trash'), t('remove')));
}

/** The list as a file (links, magnets, names, folders, notes): saved where the platform saves files. */
async function exportListFile(tasks: Task[]): Promise<void> {
  const text = JSON.stringify(exportList(tasks), null, 1); const name = `kurokawa-downloads-${new Date().toISOString().slice(0, 10)}.json`;
  try { const { saveText } = await import('../native'); await saveText(name, text, 'application/json'); toast(t('exportedList', { n: countNum(tasks.length) })); }
  catch { try { await navigator.clipboard.writeText(text); toast(t('copied')); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } }
}
/** A list brought back: a file of the app's, or links pasted (one a line); those already here skipped. */
function importListSheet(tasks: Task[]): void {
  const sh = openSheet(t('importList'), t('close'));
  const area = h('textarea', { class: 'text-input', rows: '6', dir: 'ltr', placeholder: t('importListHint') }) as HTMLTextAreaElement;
  const fin = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const file = h('input', { type: 'file', accept: '.json,.txt', hidden: true, onchange: async () => { const f = file.files?.[0]; if (f) area.value = await f.text(); } }) as HTMLInputElement;
  sh.body.append(area, h('div', { class: 'row-actions' }, file, h('button', { type: 'button', class: 'btn tonal small', onclick: () => file.click() }, icon('folder'), t('importFromFile'))), h('label', { class: 'row switch-row' }, h('span', null, t('importFinishedToo')), fin));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: async () => { if (!area.value.trim()) return; const r = await importList(area.value, { finishedToo: fin.checked }, tasks); sh.close(); toast(t('importedList', { added: countNum(r.added), skipped: localDigits(r.skipped) })); } }, icon('download'), t('importList')));
}
/** What the app has fetched: in the list now, and since it was installed. */
function statsSheet(tasks: Task[]): void {
  const sh = openSheet(t('dlStats'), t('close')); const s = stats();
  const by = (f: (x: Task) => boolean) => tasks.filter(f).length; const size = tasks.reduce((n, x) => n + (x.state === 'done' || x.state === 'seeding' ? x.total || x.done : x.done), 0);
  const rows: [string, string][] = [[t('statsAllTime'), `${countNum(s.files)} · ${formatBytes(s.bytes)}`], [t('statsSince'), new Date(s.since).toLocaleDateString(document.documentElement.lang || undefined)],
    [t('statsInList'), countNum(tasks.length)], [t('filterDone'), localDigits(by((x) => x.state === 'done' || x.state === 'seeding'))], [t('filterActive'), localDigits(by((x) => ['downloading', 'metadata', 'checking', 'queued', 'paused'].includes(x.state)))], [t('filterFailed'), localDigits(by((x) => x.state === 'failed'))],
    [t('statsTorrents'), localDigits(by((x) => x.kind === 'torrent'))], [t('statsOnDisk'), formatBytes(size)]];
  const list = h('div', { class: 'info-list' }, ...rows.map(([k, v]) => h('div', { class: 'row' }, h('span', null, k), h('b', { dir: 'auto' }, v))));
  sh.body.append(list);
  // (The storage panel: what the deduplication index knows — files hashed, links made, bytes saved, what is still on disk.)
  const p = ktPlugin() as unknown as { dedupeStats?(): Promise<{ hashed: number; links: number; saved: number; present: number; bytes: number }> } | null;
  if (p?.dedupeStats) void p.dedupeStats().then((d) => { const more: [string, string][] = [[t('statsHashed'), countNum(d.hashed)], [t('statsLinked'), `${countNum(d.links)} · ${formatBytes(d.saved)}`], [t('statsIndexed'), `${countNum(d.present)} · ${formatBytes(d.bytes)}`]]; list.append(h('div', { class: 'files-sec' }, t('statsStorage')), ...more.map(([k, v]) => h('div', { class: 'row' }, h('span', null, k), h('b', { dir: 'auto' }, v)))); if (!getSettings().dedupe) list.append(h('p', { class: 'hint' }, t('dedupeOffHint'))); }).catch(() => undefined);
}
