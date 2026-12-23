// Capture — the section (Library): episodes are added — dragged onto the section (a computer), the «Add episodes»
// picker (several at once), «From downloads», or the Files browser's «Capture» — and, with «Run by itself when I add
// a file» on (the default), each gets what the recipe asks without another tap; off, each waits for «Smart pick».
// One run at a time (progress, pause, cancel; the rest wait); a file still downloading waits and starts by itself
// once whole. An episode's results open under it, or in a side panel when asked. The gallery holds everything saved;
// the grid tool makes a sheet of any pictures. Settings: the recipe and its presets, the history, the scan cache.
import { h, icon, iconButton, openSheet, toast, pickButton } from '../ui/dom';
import { ownDrag } from '../ui/dropzone';
import { t, countLabel, countNum, getLang, formatBytes } from '../i18n';
import { onBack } from '../ui/backstack';
import { tabLine } from '../ui/phoneHeader';
import { replaceAddress, navigate } from '../router';
import { captureIO } from './io';
import { dlProgress, onDlProgress } from './live';
import { saveStateOf } from './keep';
import { progressText, throttled } from '../ui/progressText';
import { progWords } from '../ui/progress';
import { getLib, setLib, onLib, onRuns, prefs, setPrefs, sectionRecipe, addFiles, downloadVideos, runEpisode, jobOf, isBusy, thumbFor, forgetThumb, estimateFor, startLive, peekEditor, settleEnded, onEditorAsk as onEditorAskS } from './live';
import { counts, findEp, removeEpisode, clearHistory, thumbOf, episodesOnly, type LibEpisode } from './library';
import { allPresets, cleanRecipe, savePreset, removePreset, renamePreset, type Recipe } from './recipe';
import { GRID_PRESETS, type GridPreset } from './grid';
import { getSettings, updateSettings } from '../settings';
import { timeLabel, type CaptureJob } from './job';
import { itemUrl } from './ops';
import { gifControls } from './gifControls';
import { cleanLook } from './gifLook';
import { zoomOf } from '../ui/zoomOf';

const isPc = () => document.documentElement.classList.contains('pc');
const num = (n: number): string => (getLang() === 'ar' ? countNum(n) : String(n));
const VIDEO = /\.(mkv|mp4|m4v|webm|avi|mov|ts|m2ts|mts|wmv|flv|ogv|3gp)$/i;
const SIDE_W = 'kt.capture.sideW';
let started = false;

export function captureView(asked?: string): HTMLElement & { dispose?: () => void } {
  if (!started) { started = true; startLive(); }
  const io = captureIO(); const web = io.kind === 'web';
  let tab: 'episodes' | 'gallery' | 'editor' = asked === 'gallery' || asked === 'editor' ? asked : 'episodes'; let open: string | null = null;
  const offs: (() => void)[] = [];
  const fileIn = h('input', { type: 'file', accept: 'video/*,.mkv,.ts,.m2ts,.mts', multiple: true, hidden: true, onchange: () => { const fs = Array.from(fileIn.files ?? []); fileIn.value = ''; void addWebFiles(fs); } }) as HTMLInputElement;
  const body = h('div', { class: 'body cap-section' });
  const side = h('aside', { class: 'cap-side', hidden: true, 'aria-label': t('capResults') });
  const grip = h('div', { class: 'cap-side-grip', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': t('capSideResize'), tabindex: '0' });
  const main = h('div', { class: 'cap-main' }, body);
  const root = h('div', { class: 'view cap-view' },
    h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('capSection'))), h('div', { class: 'topbar-actions' },
      document.documentElement.classList.contains('pc') ? null : iconButton('search', t('findTitle'), () => navigate('/find')),
      iconButton('grid', t('capGridTool'), () => void import('./gridtool').then((m) => m.openGridTool({}))), iconButton('settings', t('capSectionSettings'), () => settingsSheet()))),
    h('div', { class: 'cap-split' }, main, grip, side), fileIn) as HTMLElement & { dispose?: () => void };

  // ---- top: the Library's two parts and the Editor (optional: only trimming and clipping need it)
  const tabs = h('div', { class: 'segmented cap-tabs', role: 'tablist', 'aria-label': t('capLibrary') });
  const pane = h('div', { class: 'cap-pane' });
  let paneCtl: { dispose(): void } | null = null;
  const drawTabs = () => tabs.replaceChildren(...([['episodes', t('capEpisodes'), 'film'], ['gallery', t('capGallery'), 'images'], ['editor', t('capEditor'), 'scissors']] as const).map(([k, l, ic]) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === k), 'aria-pressed': String(tab === k), 'data-tab': k, onclick: () => { tab = k; replaceAddress(`/capture?tab=${k}`); drawTabs(); drawPane(); } }, icon(ic), h('span', null, l))));

  // ---- the episodes
  const queueLine = h('div', { class: 'cap-queue', role: 'status', 'aria-live': 'polite' });
  const list = h('div', { class: 'cap-eps' });
  const recipeLine = h('div', { class: 'cap-recipe' });
  // (Tools 0.25.1: «Captures are no longer saved by themselves», said once.)
  const noticeBox = h('div', { class: 'cap-notice-box' });
  const drawNotice = () => { void import('./keepui').then((m) => { const n = m.saveNotice(() => drawNotice()); noticeBox.replaceChildren(...(n ? [n] : [])); noticeBox.hidden = !n; }); };
  const results = new Map<string, HTMLElement & { dispose(): void }>();
  const adds = () => h('div', { class: 'cap-adds' },
    h('button', { type: 'button', class: 'btn primary', onclick: () => void pickEpisodes() }, icon('plus'), h('span', null, t('capAddEpisodes'))),
    web ? null : h('button', { type: 'button', class: 'btn tonal', onclick: () => void fromDownloads() }, icon('download'), h('span', null, t('capFromDownloads'))),
    h('button', { type: 'button', class: 'btn tonal', 'data-act': 'cap-link', onclick: () => void import('../links/sheet').then((m) => m.openLinkSheet({ target: 'capture' })) }, icon('link'), h('span', null, t('lkAction'))));
  const drawRecipe = () => {
    const r = sectionRecipe(); const p = prefs();
    const what = r.mode === 'all' ? t('capModeAll') : [r.stills ? t('capSumStills', { n: num(r.count) }) : '', r.grid ? t('capGrid') : '', r.gifs ? t('capSumGifs', { n: num(r.gifCount) }) : ''].filter(Boolean).join(' · ');
    recipeLine.replaceChildren(h('button', { type: 'button', class: 'chip cap-recipe-chip', onclick: () => settingsSheet() }, icon('settings'), h('span', { dir: 'auto' }, t('capRecipeLine', { what }))),
      h('label', { class: 'row switch-row cap-auto' }, h('span', null, t('capAutoRun')), h('input', { type: 'checkbox', checked: p.auto, 'data-sw': 'auto', onchange: (e: Event) => { setPrefs({ auto: (e.target as HTMLInputElement).checked }); drawList(); } })));
  };
  const stateText = (e: LibEpisode): string => {
    const j = jobOf(e.id); const c = counts(e);
    switch (e.state) {
      case 'download': return t('capStDownload');
      case 'queued': return j?.state === 'waiting' ? t('capStDownload') : t('capStQueued');
      // (Tools 0.24.3: how far is said once — on the run's line above, with its bar; the card says only what it does.)
      case 'scanning': return isBusy(e.id) ? t('capStScanningNow') : t('capStQueued');
      case 'saving': return isBusy(e.id) ? t('capStSavingNow') : t('capStQueued');
      case 'saved': {
        // (Tools 0.25.1: made but not saved yet is said plainly; some saved: how many of how many.)
        const what = [c.stills ? t('capSumStills', { n: num(c.stills) }) : '', c.grids ? t('capSumGrids', { n: num(c.grids) }) : '', c.gifs ? t('capSumGifs', { n: num(c.gifs) }) : '', c.clips ? t('capSumClips', { n: num(c.clips) }) : '', c.all ? t('capSumAll', { n: num(c.all) }) : ''].filter(Boolean).join(' · ') || '—'; const k = saveStateOf(e);
        return k.state === 'none' ? t('capStMade', { what }) : k.state === 'part' ? t('capStSavedPart', { n: num(k.saved), m: num(k.total) }) : t('capStSaved', { what });
      }
      case 'failed': return t('capFailed', { why: (e.error ?? '').slice(0, 120) });
      case 'cancelled': return t('capStCancelled');
      default: return prefs().auto ? t('capStReady') : t('capStWaitsPick');
    }
  };
  // (Each part isolated: numbers keep their own order, the parts follow the page's direction.)
  const meta = (e: LibEpisode): Node[] => { const i = e.info; if (!i) return []; const parts: Node[] = [];
    for (const x of [i.width && i.height ? h('bdi', { dir: 'ltr' }, `${i.width}×${i.height}`) : null, i.duration ? h('bdi', { dir: 'ltr' }, timeLabel(i.duration)) : null, h('bdi', null, i.subs ? t('capSubsInfo', { what: i.subName || num(i.subs) }) : t('capNoSubs'))]) { if (!x) continue; if (parts.length) parts.push(document.createTextNode(' · ')); parts.push(x); }
    return parts; };
  // (Tools 0.25.1: a file still downloading says how far — «42 % · 12.4 MB of 29.6 MB», or what came when the size is
  // not known — on the app's own bar, four updates a second at most.)
  const dlBox = (id: string): HTMLElement => { const box = h('div', { class: 'cap-ep-dl', 'data-id': id }); fillDl(box); return box; };
  const fillDl = (box: HTMLElement) => { const x = dlProgress(box.dataset.id ?? ''); const r = progressText(x ? { done: x.done, total: x.total } : { done: 0 }, progWords());
    let bar = box.querySelector<HTMLElement>('.task-bar'); let words = box.querySelector<HTMLElement>('.kt-prog-text');
    if (!bar || !words) { words = h('span', { class: 'kt-prog-text', dir: 'auto' }); bar = h('div', { class: 'task-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': t('capStDownload') }, h('i')); box.replaceChildren(words, bar); }
    words.textContent = r.text; bar.classList.toggle('indeterminate', r.share === null); const i = bar.firstChild as HTMLElement;
    if (r.share === null) { i.style.width = ''; bar.removeAttribute('aria-valuenow'); } else { i.style.width = `${Math.round(r.share * 100)}%`; bar.setAttribute('aria-valuenow', String(Math.round(r.share * 100))); } };
  const dlTick = throttled(() => { for (const b of root.querySelectorAll<HTMLElement>('.cap-ep-dl')) fillDl(b); }, 250);
  offs.push(onDlProgress(() => dlTick()));
  const card = (e: LibEpisode): HTMLElement => {
    const busy = isBusy(e.id); const c = counts(e); const has = c.stills + c.grids + c.gifs + c.clips + c.all > 0; const j = jobOf(e.id);
    // (The file's own mark until a real frame is there — never an empty dark box; a frame that cannot be read keeps it.)
    const ph = h('span', { class: 'cap-ep-ph', 'aria-hidden': 'true' }, icon('film')); const im = h('img', { alt: '', hidden: true }) as HTMLImageElement; const tp = thumbOf(e);
    im.onload = () => { if (im.naturalWidth) { im.hidden = false; ph.remove(); } }; im.onerror = () => { im.remove(); };
    void (tp ? itemUrl(tp) : thumbFor(e.id)).then((u) => { if (u) im.src = u; });
    const smart = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'smart', disabled: busy || !!e.videoGone, onclick: () => void smartPick(e.id) }, icon(sectionRecipe().mode === 'all' ? 'images' : 'aperture'), h('span', null, sectionRecipe().mode === 'all' ? t('capModeAll') : t('capModePick')));
    const res = h('button', { type: 'button', class: 'btn tonal', 'data-act': 'results', disabled: !has, 'aria-expanded': String(open === e.id), onclick: () => toggleResults(e.id) }, icon('images'), h('span', null, open === e.id ? t('capHideResults') : t('capOpenResults')));
    const el = h('article', { class: 'cap-ep' + (open === e.id ? ' open' : ''), 'data-id': e.id, 'data-state': e.state },
      h('button', { type: 'button', class: 'cap-ep-thumb', 'aria-label': `${t('capOpenResults')} — ${e.name}`, disabled: !has, onclick: () => toggleResults(e.id) }, ph, im),
      h('div', { class: 'cap-ep-main' }, h('b', { class: 'cap-ep-name', title: e.name }, h('bdi', null, e.name)), h('small', { class: 'src cap-ep-meta' }, ...meta(e)),
        h('span', { class: 'cap-ep-state', 'data-state': e.state }, e.state === 'download' ? icon('download') : e.state === 'saved' ? icon(saveStateOf(e).state === 'all' ? 'check' : 'cloud') : null, h('span', null, stateText(e))),
        e.state === 'download' ? dlBox(e.id) : null),
      h('div', { class: 'cap-ep-acts' }, smart, res, busy && j ? iconButton('close', t('cancel'), () => j.cancel()) : iconButton('trash', t('capRemoveEp'), () => removeEp(e.id)),
        // (Tools 0.25.1: a video from a link kept in the cache — its own menu: save it to the device, delete it.)
        e.cached && !busy ? (() => { const b = iconButton('more', t('capEpMore'), (ev) => void import('./keepui').then((m) => m.videoMenu(e.id, ev, () => drawList()))); b.dataset.act = 'video-menu'; return b; })() : null));
    if (open === e.id && !prefs().side) { let r = results.get(e.id); if (!r) { r = resultsFor(e.id, false); results.set(e.id, r); } el.append(r); }
    return el;
  };
  const resultsFor = (id: string, inSide: boolean) => { let made: (HTMLElement & { dispose(): void }) | null = null; const holder = h('div', { class: 'cap-res-holder' }) as unknown as HTMLElement & { dispose(): void }; holder.dispose = () => made?.dispose(); void import('./results').then((m) => { made = m.resultsPane(id, { side: inSide, onClose: inSide ? () => toggleResults(id) : undefined }); holder.append(made); if (!inSide) requestAnimationFrame(() => holder.closest('.cap-ep')?.scrollIntoView({ block: 'start', behavior: 'auto' })); }); return holder; };
  let sheetClose: (() => void) | null = null;
  const toggleResults = (id: string) => {
    const was = open; for (const r of results.values()) r.dispose(); results.clear(); sheetClose?.(); sheetClose = null; side.hidden = true; side.replaceChildren(); root.classList.remove('with-side');
    open = was === id ? null : id;
    if (open && prefs().side) {
      if (isPc()) { const r = resultsFor(open, true); results.set(open, r); side.append(r); side.hidden = false; root.classList.add('with-side'); }
      else { const ep = findEp(getLib(), open); const sh = openSheet(ep?.name ?? t('capResults'), t('close'), { onClose: () => { if (open === id) { open = null; drawList(); } } }); sh.el.classList.add('cap-res-sheet'); const r = resultsFor(open, false); results.set(open, r); sh.body.append(r); sheetClose = () => { sheetClose = null; sh.close(); }; }
    }
    drawList();
  };
  function drawList(): void {
    // (A run whose end was missed is put right first — then the list is drawn from what is true.)
    settleEnded();
    const eps = episodesOnly(getLib()); if (open && !findEp(getLib(), open)) open = null;
    const keepR = new Map(results);
    list.replaceChildren(...eps.map(card));
    for (const [id, r] of keepR) if (!r.isConnected && !side.contains(r) && !document.querySelector('.cap-res-sheet')?.contains(r)) { r.dispose(); results.delete(id); }
    drawRecipe(); drawQueue(); drawNotice();
    if (!eps.length) list.replaceChildren(h('div', { class: 'empty cap-empty' }, h('div', { class: 'glyph' }, icon('aperture')), h('h2', null, t('capEmptyTitle')), h('p', null, isPc() ? t('capEmptyPc') : t('capEmptyPhone'))));
  }
  const pct = (j: CaptureJob) => Math.round((j.overall ?? j.progress) * 100);
  // (The running job's line: which episode, what it does, how far; pause or cancel it; how many wait. The one place a
  // run's progress is drawn.)
  const drawQueue = () => {
    const eps = getLib().episodes; const runs = eps.map((e) => ({ e, j: jobOf(e.id) })).filter((x): x is { e: LibEpisode; j: CaptureJob } => !!x.j && ['running', 'paused', 'queued', 'waiting'].includes(x.j.state));
    const cur = runs.find((x) => x.j.state === 'running' || x.j.state === 'paused'); const waiting = runs.filter((x) => x !== cur).length;
    if (!cur && !waiting) { queueLine.replaceChildren(); queueLine.hidden = true; return; }
    queueLine.hidden = false;
    queueLine.replaceChildren(...[
      cur ? h('div', { class: 'cap-q-run' }, h('span', { class: 'grow', dir: 'auto' }, h('b', { class: 'cap-q-name' }, h('bdi', null, cur.e.name)), h('span', { class: 'cap-q-what' }, t(({ scan: 'capPhaseScan', pick: 'capPhasePick', stills: 'capPhaseStills', grid: 'capPhaseGrid', gifs: 'capPhaseGifs', clip: 'capPhaseClip', finish: 'capPhaseFinish' } as const)[cur.j.phase]), ' ', h('bdi', { dir: 'ltr' }, `${pct(cur.j)}%`), cur.j.state === 'paused' ? ` · ${t('capPausedNow')}` : '')),
        h('button', { type: 'button', class: 'btn tonal small', onclick: () => (cur.j.state === 'paused' ? cur.j.resume() : cur.j.pause()) }, t(cur.j.state === 'paused' ? 'capResume' : 'capPause')), h('button', { type: 'button', class: 'btn small', onclick: () => cur.j.cancel() }, t('cancel'))) : null,
      cur ? h('div', { class: 'cap-bar', role: 'progressbar', 'aria-label': cur.e.name, 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(pct(cur.j)) }, h('i', { style: { width: `${pct(cur.j)}%` } })) : null,
      waiting ? h('small', { class: 'src' }, t('capQueueWaiting', { n: countLabel(waiting) })) : null].filter((x): x is NonNullable<typeof x> => !!x));
  };

  // ---- adding
  const pickEpisodes = async () => {
    if (web) { fileIn.click(); return; }
    const { pickFiles } = await import('../archives'); const ps = await pickFiles(true).catch(() => [] as string[]);
    const vids = ps.filter((p) => VIDEO.test(p)); if (ps.length && !vids.length) { toast(t('capNotVideo'), 'error'); return; }
    if (vids.length) added(await addFiles(vids.map((p) => ({ src: p, name: p.split(/[\\/]/).pop() ?? p }))));
  };
  const addWebFiles = async (fs: File[]) => { const vids = fs.filter((f) => VIDEO.test(f.name) || f.type.startsWith('video/')); if (vids.length) added(await addFiles(vids.map((f) => ({ src: URL.createObjectURL(f), name: f.name, size: f.size, mtime: f.lastModified })))); };
  const added = (r: { added: string[]; known: string[] }) => { if (r.added.length) toast(t('capAdded', { n: countLabel(r.added.length) })); else if (r.known.length) toast(t('capAlready')); tab = 'episodes'; drawTabs(); drawPane(); };
  const fromDownloads = async () => {
    const vs = await downloadVideos(); const sh = openSheet(t('capFromDownloads'), t('close')); const chosen = new Set<number>();
    if (!vs.length) { sh.body.append(h('p', { class: 'hint' }, t('capNoDownloads'))); return; }
    sh.body.append(h('div', { class: 'dest-list cap-dl-list' }, ...vs.map((v, i) => { const inp = h('input', { type: 'checkbox', 'aria-label': v.name, onchange: () => { if (inp.checked) chosen.add(i); else chosen.delete(i); go.disabled = !chosen.size; } }) as HTMLInputElement;
      return h('label', { class: 'row switch-row cap-dl-row' }, h('span', { class: 'grow' }, h('span', { dir: 'auto' }, v.name), h('small', { class: 'src' }, v.whole ? t('capDlWhole') : t('capStDownload'))), inp); })));
    const go = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: async () => { const xs = vs.filter((_, i) => chosen.has(i)); sh.close(); added(await addFiles(xs.map((v) => ({ src: v.path, name: v.name, task: v.whole ? undefined : { id: v.task.id, file: v.file } })))); } }) as HTMLButtonElement; go.append(t('capAddChosen'));
    sh.actions.classList.add('cap-actions'); sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), go);
  };
  // (A computer: episodes dropped anywhere on the section. A dropped file carries no path in the app's window, so it is
  // found by its name and size — among the downloads, then the computer's file index; else the picker is offered.)
  let depth = 0;
  const carriesFiles = (e: DragEvent) => !ownDrag() && !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files');
  root.addEventListener('dragenter', (e) => { if (!carriesFiles(e)) return; e.preventDefault(); depth++; root.classList.add('cap-drop'); });
  root.addEventListener('dragover', (e) => { if (!carriesFiles(e)) return; e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; });
  root.addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; root.classList.remove('cap-drop'); } });
  root.addEventListener('drop', (e) => {
    if (!carriesFiles(e)) return; e.preventDefault(); e.stopPropagation(); depth = 0; root.classList.remove('cap-drop');
    const fs = Array.from(e.dataTransfer?.files ?? []).filter((f) => VIDEO.test(f.name) || f.type.startsWith('video/')); if (!fs.length) { toast(t('capNotVideo'), 'error'); return; }
    void (async () => {
      if (web) { await addWebFiles(fs); return; }
      const found: { src: string; name: string; size: number; mtime: number }[] = []; const lost: string[] = [];
      for (const f of fs) { const p = await pathOfDropped(f); if (p) found.push({ src: p, name: f.name, size: f.size, mtime: f.lastModified }); else lost.push(f.name); }
      if (found.length) added(await addFiles(found));
      if (lost.length) toast(t('capDropLost', { name: lost[0] }), 'error', 7000, { label: t('capAddEpisodes'), run: () => void pickEpisodes() });
    })();
  });
  const removeEp = (id: string) => { if (open === id) toggleResults(id); forgetThumb(id); setLib(removeEpisode(getLib(), id)); };
  const smartPick = async (id: string) => {
    const r = sectionRecipe();
    if (r.mode === 'all') {
      const est = await estimateFor(id); if (!est) { runEpisode(id); return; }
      const line = t('capAllEstimate', { n: num(est.count), size: formatBytes(est.bytes) });
      if (!isPc() && !est.phoneOk) { toast(t('capAllPhoneNo'), 'error', 6000); return; }
      if (!est.confirm) { toast(line); runEpisode(id, { estimate: est }); return; }
      const sh = openSheet(t('capAllConfirmTitle'), t('close'), { stack: true }); sh.body.append(h('p', null, line), h('p', { class: 'hint' }, t('capAllConfirmBody')));
      sh.actions.classList.add('cap-actions'); sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); runEpisode(id, { estimate: est }); } }, t('capAllStart')));
      return;
    }
    const j = runEpisode(id); if (j?.state === 'waiting') toast(t('capWaiting'));
  };

  // ---- the section's settings: the run, the results, the recipe, the history, the cache
  function settingsSheet(): void {
    const sh = openSheet(t('capSectionSettings'), t('close')); sh.el.classList.add('cap-settings-sheet'); const box = h('div', { class: 'cap-form' }); sh.body.append(box);
    let r: Recipe = sectionRecipe(); let cache = { count: 0, bytes: 0 }; let estLine = '';
    let gifHere = false; let gifAddonHere = false; let keepUi: typeof import('./keepui') | null = null;
    void import('./keepui').then((m) => { keepUi = m; if (sh.el.isConnected) draw(); });
    void import('../packs').then(async (P) => { gifHere = P.packNames().includes('gif'); if (!gifHere) return; gifAddonHere = !!(await P.statusKept().catch(() => null))?.gif?.version; draw(); }).catch(() => undefined);
    const setR = (p: Partial<Recipe>) => { r = cleanRecipe({ ...r, ...p }); setPrefs({ recipe: r }); draw(); drawRecipe(); drawList(); };
    const sw = (label: string, on: boolean, fn: (v: boolean) => void, hint?: string, name?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', checked: on, 'data-sw': name ?? null, onchange: (e: Event) => fn((e.target as HTMLInputElement).checked) }));
    const seg = <T extends string>(label: string, opts: [T, string][], v: T, fn: (x: T) => void, name?: string) => h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, label), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': label, 'data-seg': name ?? null }, ...opts.map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(k === v), 'data-v': k, onclick: () => fn(k) }, l))));
    const step = (label: string, v: number, lo: number, hi: number, fn: (x: number) => void, by = 1, name?: string) => h('div', { class: 'row cap-steprow', 'data-step': name ?? null }, h('span', null, label), h('div', { class: 'cap-step', dir: 'ltr' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capLess')} — ${label}`, disabled: v <= lo, onclick: () => fn(Math.max(lo, +(v - by).toFixed(2))) }, '−'), h('output', null, String(v)), h('button', { type: 'button', class: 'icon-btn', 'aria-label': `${t('capMore')} — ${label}`, disabled: v >= hi, onclick: () => fn(Math.min(hi, +(v + by).toFixed(2))) }, '+')));
    const group = (label: string, ...kids: (HTMLElement | null | false)[]) => h('section', { class: 'cap-group' }, h('h4', null, label), ...kids.filter((x): x is HTMLElement => !!x));
    const mmss = (v: number) => timeLabel(v); const parseT = (s: string) => { const p = s.trim().split(':').map(Number); if (p.some((x) => !Number.isFinite(x))) return NaN; return p.reduce((a, b) => a * 60 + b, 0); };
    const presetRow = () => {
      const pid = prefs().preset ?? 'b:stills'; const opts = allPresets(getSettings().capture).map((p) => [p.id, p.builtin ? t(p.name as 'capPresetStills') : p.name] as [string, string]);
      const own = !pid.startsWith('b:') && opts.some((o) => o[0] === pid);
      return h('div', { class: 'row cap-presets' }, h('span', null, t('capPreset')), pickButton(t('capPreset'), opts, opts.some((o) => o[0] === pid) ? pid : 'b:stills', (id) => { const p = allPresets(getSettings().capture).find((x) => x.id === id); if (!p) return; r = cleanRecipe({ ...p.recipe, dest: r.dest, subFile: r.subFile }); setPrefs({ preset: id, recipe: r }); draw(); drawRecipe(); drawList(); }, t('close')),
        iconButton('bookmarkAdd', t('capPresetSave'), () => askName('', (name) => { const st = savePreset(getSettings().capture, name, r); updateSettings({ capture: st }); setPrefs({ preset: st.lastPreset }); toast(t('capPresetSaved', { name })); draw(); })),
        own ? iconButton('pen', t('capPresetRename'), () => askName(opts.find((o) => o[0] === pid)?.[1] ?? '', (name) => { updateSettings({ capture: renamePreset(getSettings().capture, pid, name) }); draw(); })) : null,
        own ? iconButton('delete', t('capPresetDelete'), () => { updateSettings({ capture: removePreset(getSettings().capture, pid) }); setPrefs({ preset: 'b:stills' }); draw(); }) : null);
    };
    const askName = (was: string, done: (name: string) => void) => {
      const s2 = openSheet(t('capPresetNamePrompt'), t('close'), { stack: true }); const inp = h('input', { type: 'text', class: 'cap-text', value: was, 'aria-label': t('capPresetNamePrompt'), placeholder: t('capPresetNamePrompt') }) as HTMLInputElement;
      s2.body.append(inp); s2.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const nm = inp.value.trim(); if (!nm) { inp.focus(); return; } s2.close(); done(nm); } }, t('capSave'))); setTimeout(() => inp.focus(), 50);
    };
    const chooseSub = async () => { const { pickFiles } = await import('../archives'); const [p] = (await pickFiles(false).catch(() => [] as string[])).filter((x) => /\.(ass|ssa|srt|vtt)$/i.test(x)); if (p) setR({ subFile: p, subs: 'drawn' }); };
    const chooseDir = async () => { const d = await io.pickDir(); if (d) setR({ dest: d }); };
    function draw(): void {
      const p = prefs(); const pc = isPc(); const gp: GridPreset = (Object.keys(GRID_PRESETS) as GridPreset[]).find((k) => GRID_PRESETS[k].cols === r.grid_.cols && GRID_PRESETS[k].width === r.grid_.width) ?? 'storyboard';
      const pick = r.mode === 'pick';
      box.replaceChildren(...[
        group(t('capSetRun'), sw(t('capAutoRun'), p.auto, (v) => { setPrefs({ auto: v }); draw(); drawRecipe(); drawList(); }, t('capAutoRunHint'), 'auto'),
          sw(t('capSideResults'), p.side, (v) => { setPrefs({ side: v }); if (open) { const id = open; toggleResults(id); toggleResults(id); } draw(); }, pc ? t('capSideResultsPc') : t('capSideResultsPhone'), 'side')),
        // (Tools 0.25.1: saving is the user's choice — off by default; the room the unsaved results take, «Clear unsaved».)
        keepUi ? group(t('capSetSaving'), keepUi.autoSaveSwitch(() => { draw(); drawList(); }), keepUi.unsavedRow(() => { draw(); drawList(); }), ...(web ? [] : keepUi.videoRows(() => { draw(); drawList(); }))) : null,
        group(t('capSetRecipe'), presetRow(),
          web ? null : seg(t('capMode'), [['pick', t('capModePick')], ['all', t('capModeAll')]], r.mode, (v) => setR({ mode: v }), 'mode'),
          ...(pick ? [
            step(t('capStills'), r.count, 1, 60, (v) => setR({ count: v }), 1, 'count'),
            sw(t('capAlsoGrid'), r.grid, (v) => setR({ grid: v }), undefined, 'grid'),
            ...(r.grid ? [seg(t('capGridLook'), [['storyboard', t('capPresetStoryboard')], ['compact', t('capPresetCompact')], ['strip', t('capPresetStrip')]], gp, (v: GridPreset) => setR({ grid_: { ...GRID_PRESETS[v] } }), 'gridlook'),
              step(t('capGridColumns'), r.grid_.cols, 1, 8, (v) => setR({ grid_: { ...r.grid_, cols: v } }), 1, 'cols'), step(t('capGtGap'), r.grid_.gap, 0, 48, (v) => setR({ grid_: { ...r.grid_, gap: v } }), 4, 'gap'),
              sw(t('capGridHeader'), r.grid_.header, (v) => setR({ grid_: { ...r.grid_, header: v } }), undefined, 'header'), sw(t('capGridLabels'), r.grid_.labels, (v) => setR({ grid_: { ...r.grid_, labels: v } }))] : []),
            web ? null : step(t('capGifs'), r.gifs ? r.gifCount : 0, 0, 12, (v) => setR(v ? { gifs: true, gifCount: v } : { gifs: false }), 1, 'gifs'),
            ...(r.gifs && !web ? [step(t('capGifMin'), r.gif.minLen, 0.5, 10, (v) => setR({ gif: { ...r.gif, minLen: v } }), 0.5, 'gifmin'), step(t('capGifMax'), r.gif.maxLen, 1, 15, (v) => setR({ gif: { ...r.gif, maxLen: v } }), 0.5, 'gifmax'),
              ...gifControls(cleanLook({ ...(r.gif.look ?? {}), fps: r.gif.fps, width: r.gif.width }), (l) => setR({ gif: { ...r.gif, look: l, fps: l.fps, width: l.width } }))] : []),
            sw(t('capSkipRanges'), r.skipRanges, (v) => setR({ skipRanges: v }), t('capSkipRangesHint')), sw(t('capDropDupes'), r.dropDupes, (v) => setR({ dropDupes: v })), sw(t('capRejectBad'), r.rejectBad, (v) => setR({ rejectBad: v })),
          ] : [
            sw(t('capAllDistinct'), r.allDistinct, (v) => setR({ allDistinct: v }), t('capAllDistinctHint'), 'distinct'),
            seg(t('capAllRange'), [['whole', t('capAllWhole')], ['part', t('capAllPart')]], r.range ? 'part' : 'whole', (v) => setR({ range: v === 'part' ? { a: 0, b: 120 } : null }), 'range'),
            r.range ? h('div', { class: 'cap-range', dir: 'ltr' }, h('label', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capAllFrom')), h('input', { type: 'text', inputmode: 'numeric', class: 'cap-text', value: mmss(r.range.a), 'aria-label': t('capAllFrom'), onchange: (e: Event) => { const a = parseT((e.target as HTMLInputElement).value); if (Number.isFinite(a) && a < r.range!.b) setR({ range: { a, b: r.range!.b } }); else draw(); } })),
              h('label', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capAllTo')), h('input', { type: 'text', inputmode: 'numeric', class: 'cap-text', value: mmss(r.range.b), 'aria-label': t('capAllTo'), onchange: (e: Event) => { const b = parseT((e.target as HTMLInputElement).value); if (Number.isFinite(b) && b > r.range!.a) setR({ range: { a: r.range!.a, b } }); else draw(); } }))) : null,
            r.range ? null : sw(t('capSkipRanges'), r.skipRanges, (v) => setR({ skipRanges: v })),
            h('div', { class: 'row cap-est' }, h('span', { class: 'grow src', 'aria-live': 'polite' }, estLine || t('capAllEstHint')), h('button', { type: 'button', class: 'btn tonal small', disabled: !getLib().episodes.length, onclick: async () => { estLine = t('capAllEstimating'); draw(); const e0 = getLib().episodes[0]; const est = e0 ? await estimateFor(e0.id) : null; estLine = est ? `${e0!.name}: ${t('capAllEstimate', { n: num(est.count), size: formatBytes(est.bytes) })}` : t('capAllEstHint'); draw(); } }, t('capEstimate'))),
          ]),
          h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capSubs')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capSubs'), 'data-seg': 'subs' },
            h('button', { type: 'button', 'aria-pressed': String(r.subs === 'off'), 'data-v': 'off', onclick: () => setR({ subs: 'off' }) }, t('capSubsOff')), h('button', { type: 'button', 'aria-pressed': String(r.subs === 'drawn'), 'data-v': 'drawn', onclick: () => setR({ subs: 'drawn' }) }, t('capSubsDrawn')))),
          r.subs === 'drawn' && !web ? h('div', { class: 'row cap-subfile' }, h('span', { class: 'grow', dir: 'auto' }, r.subFile ? t('capSubChosen', { name: r.subFile.split(/[\\/]/).pop() ?? '' }) : t('capSubFileHint')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void chooseSub() }, t('capSubChoose')), r.subFile ? iconButton('close', t('capSubClear'), () => setR({ subFile: undefined })) : null) : null,
          seg(t('capFormat'), [['png', 'PNG'], ['jpg', 'JPEG'], ['webp', 'WebP']], r.format, (v) => setR({ format: v }), 'format'),
          pick ? h('div', { class: 'cap-field' }, h('span', { class: 'cap-label' }, t('capNaming')), h('div', { class: 'segmented cap-seg', role: 'group', 'aria-label': t('capNaming') }, ...([['number', t('capNameNumber')], ['file', t('capNameFile')], ['custom', t('capNameCustom')]] as const).map(([k, l]) => h('button', { type: 'button', 'aria-pressed': String(r.naming.preset === k), onclick: () => setR({ naming: { ...r.naming, preset: k, pattern: undefined } }) }, l)))) : null,
          pick && r.naming.preset === 'custom' ? h('input', { type: 'text', class: 'cap-text', dir: 'auto', 'aria-label': t('capNameCustomField'), placeholder: t('capNameCustomField'), value: r.naming.custom, onchange: (e: Event) => setR({ naming: { ...r.naming, custom: (e.target as HTMLInputElement).value } }) }) : null,
          pick ? sw(t('capNameTime'), r.naming.includeTime, (v) => setR({ naming: { ...r.naming, includeTime: v } })) : null),
        web ? null : group(t('capWhere'),
          pc ? h('div', { class: 'cap-path' }, h('input', { type: 'text', class: 'cap-text', dir: 'ltr', 'aria-label': t('capPath'), placeholder: t('capPathDefault'), value: r.dest, onchange: (e: Event) => setR({ dest: (e.target as HTMLInputElement).value.trim() }) }), h('button', { type: 'button', class: 'btn tonal', onclick: () => void chooseDir() }, t('capBrowse')))
            : h('div', { class: 'row' }, h('span', { dir: 'auto', class: 'cap-dest grow' }, r.dest ? r.dest.split('/').slice(-2).join('/') : t('capFolderDefault')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => void chooseDir() }, icon('folder'), h('span', null, t('capChooseFolder')))),
          pc ? sw(t('capFolderEach'), r.folder.make, (v) => setR({ folder: { ...r.folder, make: v, mode: 'episode' } }), undefined, 'folder') : null),
        // (Tools 0.24: «GIF engine» — Automatic / Built-in / the High-quality GIF add-on —, only where the add-on can be.)
        gifHere ? group(t('capGifs'), seg(t('gifEngine'), [['auto', t('gifEngineAuto')], ['builtin', t('gifEngineBuiltin')], ['addon', t('gifEngineAddon')]], getSettings().capture?.gifEngine ?? 'auto', (v) => { updateSettings({ capture: { ...(getSettings().capture ?? { presets: [] }), gifEngine: v } }); draw(); }, 'gifengine'),
          h('div', { class: 'row cap-gifaddon' }, h('small', { class: 'grow src', 'data-addon': gifAddonHere ? 'here' : 'none' }, gifAddonHere ? t('gifAddonHere') : t('gifAddonNone')),
            gifAddonHere ? null : h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'get-gif-addon', onclick: async () => { const P = await import('../packs'); if (await P.ensurePacks(['gif'], t('gifAddonWhy'))) { gifAddonHere = true; draw(); } } }, icon('download'), h('span', null, t('gifAddonGet'))))) : null,
        group(t('capSetHistory'),
          sw(t('capNoHistory'), !p.keep, (v) => { setPrefs({ keep: !v }); draw(); }, t('capNoHistoryHint'), 'nohistory'),
          h('button', { type: 'button', class: 'btn tonal cap-clear', 'data-act': 'clear-history', disabled: !getLib().episodes.length, onclick: () => clearAsk() }, icon('history'), h('span', null, t('capClearHistory')))),
        // (Tools 0.24.4: what could not be saved, and why — copied whole for the owner's report.)
        captureIO().kind === 'web' ? null : group(t('capSaveLog'), h('div', { class: 'row' }, h('small', { class: 'grow src' }, t('capSaveLogHint')), h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'save-log', onclick: () => void import('./savelog').then((m) => m.openSaveLog()) }, icon('info'), h('span', null, t('details'))))),
        group(t('capSetCache'), h('div', { class: 'row' }, h('span', { class: 'grow', 'data-cache': '' }, t('capCacheLine', { n: countLabel(cache.count), size: formatBytes(cache.bytes) })), h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'clear-cache', disabled: !cache.count, onclick: async () => { const { forgetScans } = await import('./scan'); await forgetScans(); (await import('./ops')).forgetPrep(); cache = { count: 0, bytes: 0 }; toast(t('capCacheCleared')); draw(); } }, t('capClearCache')))),
      ].filter((x): x is NonNullable<typeof x> => !!x));
    }
    draw(); void import('./scan').then((m) => m.scanCacheInfo()).then((c) => { cache = c; if (sh.el.isConnected) draw(); });
  }
  // «Clear history»: the list goes; whether the saved files go too is asked apart (no by default).
  const clearAsk = () => {
    const files = clearHistory(getLib()).files; const sh = openSheet(t('capClearHistory'), t('close'), { stack: true }); let del = false;
    sh.body.append(...[h('p', null, t('capClearBody')), files.length ? h('label', { class: 'row switch-row' }, h('span', null, t('capClearFilesToo', { n: countLabel(files.length) }), h('small', { class: 'src' }, t('capClearFilesHint'))), h('input', { type: 'checkbox', 'data-sw': 'delete-files', checked: false, onchange: (e: Event) => { del = (e.target as HTMLInputElement).checked; } })) : null].filter((x): x is NonNullable<typeof x> => !!x));
    sh.actions.classList.add('cap-actions'); sh.actions.append(h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('cancel')), h('button', { type: 'button', class: 'btn primary', 'data-act': 'confirm-clear', onclick: async () => {
      sh.close(); if (open) toggleResults(open); for (const e of getLib().episodes) forgetThumb(e.id);
      if (del) { const { deleteItems } = await import('./ops'); await deleteItems(files); }
      setLib(clearHistory(getLib()).lib); toast(del ? t('capClearedFiles') : t('capCleared'));
    } }, t('capClear')));
  };

  // ---- the pane shown
  function drawPane(): void {
    paneCtl?.dispose(); paneCtl = null;
    root.classList.toggle('cap-editing', tab === 'editor');
    if (tab === 'editor') { void import('./editor').then((m) => { if (tab !== 'editor') return; const e = m.editorPane(); paneCtl = e; pane.replaceChildren(e); }); return; }
    if (tab === 'gallery') { void import('./gallery').then((m) => { if (tab !== 'gallery') return; const g = m.galleryPane(); paneCtl = g; pane.replaceChildren(g); }); return; }
    pane.replaceChildren(...[adds(), isPc() && !web ? h('p', { class: 'src cap-drop-hint' }, icon('upload'), h('span', null, t('capDropHint'))) : null, noticeBox, recipeLine, queueLine, list].filter((x): x is NonNullable<typeof x> => !!x)); drawList();
  }
  // (The player's «Open in editor»: the editor shown on that episode.)
  offs.push(onEditorAskS(() => { if (tab !== 'editor') { tab = 'editor'; drawTabs(); drawPane(); } }));
  if (peekEditor()) tab = 'editor';
  body.append(pane); if (isPc()) body.prepend(tabs); else root.insertBefore(tabLine(tabs, body), root.children[1]);
  drawTabs(); drawPane();
  offs.push(onLib(() => { if (tab === 'episodes' && root.isConnected) drawList(); }));
  offs.push(onRuns((_id, j) => { if (!root.isConnected) return; if (j.state === 'done' || j.state === 'failed' || j.state === 'cancelled') { if (tab === 'episodes') queueMicrotask(() => drawList()); else drawQueue(); } else drawQueue(); }));
  // (A window brought back from the background: drawn again from the runs' own state — an end missed meanwhile shown.)
  const vis = () => { if (document.visibilityState === 'visible' && root.isConnected && tab === 'episodes') drawList(); };
  document.addEventListener('visibilitychange', vis); offs.push(() => document.removeEventListener('visibilitychange', vis));
  // (The side panel's width: dragged, kept.)
  let sw0 = 420; try { sw0 = Number(localStorage.getItem(SIDE_W)) || 420; } catch { /* private */ } root.style.setProperty('--cap-side-w', `${sw0}px`);
  grip.addEventListener('pointerdown', (e) => { e.preventDefault(); grip.setPointerCapture(e.pointerId); const x0 = e.clientX, w0 = side.getBoundingClientRect().width; const rtl = document.documentElement.dir === 'rtl';
    const z = zoomOf(side); const mv = (m: PointerEvent) => { const w = Math.max(320, Math.min(window.innerWidth * 0.6, w0 + (rtl ? m.clientX - x0 : x0 - m.clientX)) / z); root.style.setProperty('--cap-side-w', `${Math.round(w)}px`); };
    const up = () => { grip.removeEventListener('pointermove', mv); grip.removeEventListener('pointerup', up); try { localStorage.setItem(SIDE_W, String(Math.round(side.getBoundingClientRect().width / z))); } catch { /* private */ } };
    grip.addEventListener('pointermove', mv); grip.addEventListener('pointerup', up); });
  offs.push(onBack(() => { if (!root.isConnected) return false; if (open) { toggleResults(open); return true; } if (tab !== 'episodes') { tab = 'episodes'; replaceAddress('/capture?tab=episodes'); drawTabs(); drawPane(); return true; } return false; }, 'subpage', 'capture results'));
  root.dispose = () => { for (const f of offs) f(); paneCtl?.dispose(); for (const r of results.values()) r.dispose(); sheetClose?.(); };
  // (A link handed to the section — «#/capture?link=…», from a share or another view —: the 🔗 sheet with it, read at once.)
  const linkAsked = () => { const q = /[?&]link=([^&]+)/.exec(location.hash); if (!q) return; let l = ''; try { l = decodeURIComponent(q[1]); } catch { /* as is */ }
    // (Taken off the address once read: Back or a redraw does not open it again.)
    replaceAddress(location.hash.slice(1).replace(/([?&])link=[^&]*&?/, '$1').replace(/[?&]$/, ''));
    void import('../links/sheet').then((m) => m.openLinkSheet({ target: 'capture', text: l })); };
  linkAsked(); window.addEventListener('hashchange', linkAsked); offs.push(() => window.removeEventListener('hashchange', linkAsked));
  return root;
}

/** Where a dropped file is on this computer: its own path when the window gives one, else the download or the file
 *  index entry of the same name and size. */
async function pathOfDropped(f: File): Promise<string | null> {
  const own = (f as File & { path?: string }).path; if (own) return own;
  const d = window.kurokawaTools as unknown as { pathForFile?(f: File): string | Promise<string>; fileSearch?(o: { text: string; sizeMin?: number; sizeMax?: number; limit?: number }): Promise<{ hits?: { path: string; size: number; name: string }[] }> } | undefined;
  try { const p = await d?.pathForFile?.(f); if (p) return p; } catch { /* none */ }
  try { const hit = (await downloadVideos()).find((v) => v.name === f.name); if (hit) return hit.path; } catch { /* none */ }
  try { const r = await d?.fileSearch?.({ text: f.name, sizeMin: f.size, sizeMax: f.size, limit: 5 }); const hit = r?.hits?.find((x) => x.name === f.name && (!x.size || x.size === f.size)); if (hit) return hit.path; } catch { /* none */ }
  return null;
}
