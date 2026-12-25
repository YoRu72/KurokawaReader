// One show: its cover and facts, the synopsis, the list entry (status, progress, score — written to AniList,
// kept and sent later when offline), relations, and the episodes — each found as a torrent through the
// providers and added as a download (in order, so it can play while it comes); a batch for the whole show.
import { sameBatch } from '../streams/batch';
import { dubLine } from './dubMark';
import { dubOf } from '../anime/dubs';
import { arrangeSections } from '../library/detailLayout';
import { h, icon, iconButton, toast, openSheet, pickButton, onLongPress } from '../ui/dom';
import * as L from '../anime/myLibrary';
import { titleOfAnime } from '../anime/libSync';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { menuCards } from './menuCards';
import { t, localDigits, countEpisodes, formatBytes, dateLocale, countResults } from '../i18n';
import { back, navigate } from '../router';
import { getSettings, updateSettings } from '../settings';
import { getEngine } from '../engine';
import * as al from '../anilist';
import { isQueued } from '../library/queue';
import { titleWait } from '../ui/titleWait';
import { episodePic } from '../ui/discover';
import { gather } from '../ui/gather';
import type { Anime, AlEntry } from '../anilist';
import { fmtUntil, titleOf, itemOf, fmtFormat, statusName, tickCountdowns, malOn } from './anime';
import { groupsOfRelease } from '../releases/ofTitle';
import { favStar, favTag, withStar } from '../ui/favStar';
import { buildQuery, searchAll, rank, bluRayFirstOn, releaseTags, markPicks, providers, servesStreams, syncBuiltins, magnetOf, type TorrentResult, type ProviderEntry } from '../anime/providers';
import { parseFilename, matchesEpisode } from '../anime/anitomy';
import { ruleOf, saveRule, dropRule, downloadRange, fillersOf, checkRules, startAuto, type AutoRule } from '../anime/auto';
import type { Task } from '../engine/types';
import { coverOf } from '../anime/covers';
import { netLoad } from './animeNet';
import { animeWords, tagChip } from './tagTap';
import { idleWarm } from '../anime/idleWarm';
import { advisoryLine, alertSwitch } from './tvExtras';
import { ratingValue } from '../tv/extras';
import { reviewIcon } from '../anime/reviewIcon';
import type { ShowNote } from '../anime/notes';
import { haveSet, missingEps, type ShowIndex, type EpInfo, type EpCopy, type DiskFile } from '../anime/epIndex';
import { onBack } from '../ui/backstack';
import { epDl } from '../downloads/epDlState';
import { epDlButton, type EpDlButton } from './epDlButton';
import { openEpMenu } from './epDownloadsMenu';
import * as TH from './titleHead';
import * as EL from './epList';
import * as INF from './animeInfo';
import * as PIC from './showPictures';
import { recapSlot } from './recap';
import { matchEp, scrollTarget, stoppedAt, type EpProgress } from '../tv/epLogic';
import { randomEpisode, hasTrackers } from '../tv/extras';
import type { TvEpisode } from '../tv/cinemeta';
import { genreName } from '../anime/genres';

export function animeEntryView(id: number): HTMLElement & { dispose?: () => void } {
  // (The loader's own place at the top of the page: its placeholders, then its thin line or what it has to say.)
  const net = h('div', { class: 'entry-net' }); const body = h('div', { class: 'body anime-entry' }, net);
  const title = h('div', { class: 'title echo' }, h('span', null, ''));
  const root = h('div', { class: 'view anime-entry-view' }, h('header', { class: 'topbar' }, iconButton('back', t('back'), () => back('/anime')), title, h('div', { class: 'topbar-actions' })), body) as HTMLElement & { dispose?: () => void };
  const ctl = new AbortController();
  let a: Anime | null = null; let rcp: HTMLElement | undefined; let trk: HTMLElement | null | undefined; let skProg = 0; let gone = false; let range = -1; let fillers = new Set<number>(); let streams = 0; let art = new Map<number, al.EpisodeArt>();
  // (What the page says beyond the catalogue — views/animeInfo.ts —: the kept record at once, the newer one when it comes.)
  let info: INF.Info | null = null; const spcOpen = { on: false }; INF.infoCss(); PIC.picturesCss(); TH.titleCss(); INF.withTitles(() => soon());
  const setInfo = (i: INF.Info) => { if (gone || info === i) return; info = i; art = al.episodesArt(i.eps); if (a && (i.at || i.eps.size)) soon(); moreShots(); };
  // Its pictures: the cover (the reader's own first), the banner, then those of the show's record and of the film database.
  let tmShots: PIC.Shot[] = []; let tmAsked = false; const picRow = PIC.picturesRow(() => (a ? titleOf(a) : ''));
  const shots = (): PIC.Shot[] => { const own = coverOf(a!); return PIC.joinShots([own ? { url: own, kind: 'poster', sub: t('coverTitle') } : null, a!.cover ? { url: a!.cover, kind: 'poster' } : null, a!.banner ? { url: a!.banner, kind: 'banner' } : null], info?.pics ?? [], tmShots); };
  const moreShots = () => { if (!a || !info?.ids.tmdb || tmAsked) return; tmAsked = true; void INF.databaseShots(a, info).then((xs) => { if (gone || !xs.length) return; tmShots = xs; soon(); }).catch(() => { tmAsked = false; }); };
  // (The user's notes on this show — loaded with its page, kept on the device — and the module that draws them.)
  let notes: ShowNote[] = []; let NV: typeof import('./animeNotes') | null = null;
  // (Its further parts — other titles, tags, related covers, characters, statistics, recommendations, discussions —
  // a module of their own, loaded after the page.)
  let MORE: import('./animeMore').MoreParts | null = null;
  // (The head kept while what it shows is the same, so that its cover is never drawn again; the page's sections as last
  // built, so that a part that came is put in place and the rest is left alone.)
  let headOf = ''; let headEl: HTMLElement | null = null; let place: (() => void) | null = null;
  // (The awards the show won — views/awardsUi.ts, its data fetched with it once the show is here.)
  let AWU: typeof import('./awardsUi') | null = null;
  // (After an episode watched in the player: its row brought into view, and «Review it?» offered once.)
  let dropBar: (() => void) | null = null;
  const askReview = (ep: number) => {
    if (gone || !a || getSettings().animeAskReview === false || notes.some((x) => !x.review && x.ep === ep)) return;
    try { sessionStorage.removeItem('kt.anime.reviewAsk'); } catch { /* none */ }
    dropBar?.(); void import('./animeNotes').then((m) => { if (!gone) dropBar = m.reviewBar(ep, () => openNote(ep)); });
  };
  const pending = (key: string): { id: number; ep: number; at?: number } | null => { try { const x = JSON.parse(sessionStorage.getItem(key) ?? 'null'); return x && x.id === id ? x : null; } catch { return null; } };
  // (The status and progress as the library has them: ahead of the page's own when an episode was just watched or a
  // change waits to be sent, and the only ones there are without an account.)
  // (`read`: the page as AniList has just told it — what it says of a title with nothing waiting here is the newer, and
  // the library is told; else «one more» would be counted from an older number and written over it.)
  const fromLib = (read = false) => { if (!a) return; const l = L.entry(id); if (read && al.linked() && a.entry && !a.mirror && l?.base && !L.dirty(l)) { if (l.progress !== a.entry.progress || l.status !== a.entry.status) L.noteRemote({ ...titleOfAnime(a), status: a.entry.status, progress: a.entry.progress, score: a.entry.score, at: Date.now() }, true); return; } if (al.linked() && (!l || (l.base ? !L.dirty(l) && !!a.entry && l.progress === a.entry.progress && l.status === a.entry.status : l.src === 'files'))) return; a.entry = l ? { ...(al.linked() ? a.entry : undefined), status: l.status, progress: l.progress, score: (al.linked() ? a.entry?.score : l.score) ?? l.score ?? 0 } : undefined; };
  const onLib = (e: Event) => { if (!a || gone || !(e as CustomEvent<{ ids: number[] }>).detail?.ids.includes(id)) return; if (al.linked() && !L.entry(id)) { if (!a.entry?.id) a.entry = undefined; draw(); return; } fromLib(); draw(); };
  window.addEventListener('kt-anime-library', onLib);
  const onWatched = (e: Event) => { const d = (e as CustomEvent<{ id: number; ep: number }>).detail; if (d?.id === id) { if (NV) askReview(d.ep); focusEp(); loadProg(); } };
  window.addEventListener('kt-anime-watched', onWatched);
  const focusEp = () => { const f = pending('kt.anime.focusEp'); if (!f) return; requestAnimationFrame(() => { const row = body.querySelector<HTMLElement>(`.ep-row[data-ep="${f.ep}"]`); if (row) { row.scrollIntoView({ block: 'center' }); try { sessionStorage.removeItem('kt.anime.focusEp'); } catch { /* none */ } } }); };
  const { soon, began } = gather(() => draw(), () => !gone && !!a);
  const notesChanged = () => void import('../anime/notes').then((N) => N.notesOf(id)).then((x) => { notes = x; soon(); });
  const openNote = (n: number) => void import('./animeNotes').then((m) => m.noteSheet(a!, n, notes.find((x) => !x.review && x.ep === n), notesChanged));
  // (AN3) The episode index: the engine's downloads, this show's files on the disk, the paths found gone — rebuilt in
  // memory whenever one of them changes.
  let ix: ShowIndex | null = null; let tasks: Task[] = []; let diskList: DiskFile[] = []; let goneSet = new Set<string>(); let aired0 = 0;
  // (The list's search, hidden episodes shown or not, each episode's watched share, and the list opened at the next one.)
  let query = ''; let showHidden = false; let prog = new Map<string, EpProgress>();
  // (The show's other seasons, walked behind the page: picked from the list's heading — src/views/animeFranchise.ts.)
  let fr: import('./animeFranchise').Season[] | null = null;
  const search = EL.searchBox((q) => { query = q.trim(); draw(); }); const auto = EL.autoScroller(root);
  const loadProg = () => void EL.progressOf({ anilistId: id }).then((m) => { prog = m; soon(); }).catch(() => undefined);
  let filter: TH.EpShow = 'all'; let grid = (() => { try { return localStorage.getItem(GRID_KEY) === '1'; } catch { return false; } })();
  let S: typeof import('../anime/epState') | null = null;
  const reindex = () => { if (!a || !S) return; ix = S.indexOf(tasks, { a, titles: al.titlesOf(a), disk: diskList, gone: goneSet, aired: aired0 || (a.episodes ?? 0) }); };
  const pcNow = () => document.documentElement.classList.contains('pc');
  const taskOf = (id?: string) => tasks.find((x) => x.id === id);
  /** Play an episode: the index's best copy (a download's file, a file on the disk), else watched now. */
  const playEp = (n: number) => {
    const b = ix?.eps.get(n)?.best; const st = ix?.eps.get(n)?.state;
    if (b && (st === 'downloaded' || st === 'ondisk' || st === 'partly')) {
      if (b.kind === 'task') { const x = taskOf(b.taskId); if (x) { void import('./player').then((m) => m.playTaskFile(x, b.fileIdx ?? 0)); return; } }
      if (b.path) { void import('./anime').then((m) => m.playLocal(a!, n, b.path!, b.name)); return; }
    }
    void import('../anime/watch').then((m) => m.watchEpisode(a!, n, `${titleOf(a!)} · ${t('episodeN', { n })}`));
  };
  const playExtra = async (x: import('../anime/epIndex').ExtraInfo) => {
    const tk = taskOf(x.taskId); if (tk && x.fileIdx !== undefined) { const m = await import('./player'); await m.playTaskFile(tk, x.fileIdx); return; }
    if (x.path) { const { localFileUrl } = await import('../player/files'); const u = await localFileUrl(x.path); if (!u) { toast(t('playerCantPlay'), 'error'); return; } const { openPlayer } = await import('./player'); await openPlayer(u, x.name, { localPath: x.path }); }
  };
  /** «Play with…»: the app's own ways and the device's apps that open a video, as Files offers them. */
  const playWith = async (path: string, name: string, n: number) => {
    const ow = await import('./openWith'); const c = await ow.chooseOpener({ name, path }, 'video/*', pcNow()); if (!c) return;
    if ('own' in c) {
      if (c.own === 'player') { const m = await import('./anime'); await m.playLocal(a!, n, path, name); return; }
      const d = window.kurokawaTools as unknown as { openPath?(p: string): Promise<unknown> } | undefined; if (d?.openPath) { await d.openPath(path); return; }
      toast(t('playerCantPlay'), 'error'); return;
    }
    const pl = (await import('../native')).ktPlugin() as unknown as { openIn?(o: { path: string; mime: string; pkg: string; cls?: string }): Promise<unknown> } | null;
    try { if (!pl?.openIn) throw new Error('none'); await pl.openIn({ path, mime: 'video/*', pkg: c.app.pkg, cls: c.app.cls }); } catch { toast(t('playerCantPlay'), 'error'); }
  };
  const deleteEp = async (n: number, b: EpCopy) => {
    const D = await import('./epDelete');
    const after = () => { if (b.path) goneSet.add(b.path); void refreshTasks(); };
    if (b.kind === 'task') { const x = taskOf(b.taskId); if (x) await D.deleteEpisodeSheet(x, n, after, undefined, b.fileIdx, canSel(n) ? () => toggleEp(n) : undefined, itemOf(a!)); return; }
    if (b.path) await D.deleteDiskSheet(b.path, n, after, itemOf(a!));
  };
  /* ---------- several episodes selected (a downloaded file each), deleted together ---------- */
  let sel: Set<number> | null = null; let lastPick = 0; let unSelBack: (() => void) | null = null;
  const canSel = (n: number) => { const ie = ix?.eps.get(n); return !!ie?.best && (ie.state === 'downloaded' || ie.state === 'ondisk') && ie.best.state !== 'gone'; };
  const shownEps = () => [...body.querySelectorAll<HTMLElement>('.ep-row')].map((r) => Number(r.dataset.ep));
  const selCount = h('span', { class: 'grow', role: 'status' });
  const selDel = h('button', { type: 'button', class: 'btn text danger small', onclick: () => void delSel() }, icon('trash'), t('epDeleteYes')) as HTMLButtonElement;
  const selBar = h('div', { class: 'select-bar ep-selbar', hidden: true }, iconButton('close', t('cancel'), () => exitSel()), selCount,
    h('div', { class: 'ep-sel-acts' }, h('button', { type: 'button', class: 'btn text small', onclick: () => selAll() }, t('dlSelectAll')), selDel));
  const paintSel = () => {
    if (sel) for (const n of sel) if (!canSel(n)) sel.delete(n);
    root.classList.toggle('ep-selecting', !!sel); selBar.hidden = !sel;
    for (const r of body.querySelectorAll<HTMLElement>('.ep-row')) {
      const n = Number(r.dataset.ep); const can = canSel(n);
      r.classList.toggle('picked', !!sel?.has(n)); r.classList.toggle('nosel', !!sel && !can);
      if (sel && can) r.setAttribute('aria-pressed', String(sel.has(n))); else r.removeAttribute('aria-pressed');
    }
    if (sel) { selCount.textContent = t('dlSelected', { n: localDigits(sel.size) }); selDel.disabled = !sel.size; }
  };
  const exitSel = () => { sel = null; lastPick = 0; unSelBack?.(); unSelBack = null; paintSel(); };
  /** An episode picked or let go (entering the selection); `range`: every episode shown between the last one picked and this one. */
  const toggleEp = (n: number, range = false) => {
    if (!canSel(n)) return;
    if (!sel) { sel = new Set(); lastPick = 0; unSelBack = onBack(() => { if (!sel || !root.isConnected) return false; exitSel(); return true; }, 'selection', 'episode selection'); }
    if (range && lastPick && lastPick !== n) { const lo = Math.min(lastPick, n), hi = Math.max(lastPick, n); for (const k of shownEps()) if (k >= lo && k <= hi && canSel(k)) sel.add(k); }
    else if (sel.has(n)) sel.delete(n); else sel.add(n);
    lastPick = n; paintSel();
  };
  const selAll = () => { if (!sel) return; for (const k of shownEps()) if (canSel(k)) sel.add(k); paintSel(); };
  const delSel = async () => {
    if (!sel?.size || !ix) return;
    const picks = [...sel].filter(canSel).sort((x, y) => x - y).map((n) => ({ n, b: ix!.eps.get(n)!.best! })); if (!picks.length) return;
    const size = picks.reduce((s, p) => s + (p.b.size || 0), 0);
    const what = countEpisodes(picks.length) + (size ? ` · ${formatBytes(size)}` : '');
    const { confirmSheet } = await import('../ui/askFirst');
    const lib = await (await import('./libActions')).keepPart([itemOf(a!)]);
    if (!(await confirmSheet(t('epSelDeleteAsk', { what }), lib ? [lib.el] : [], t('epDeleteYes')))) return;
    const r = await (await import('./epDelete')).deleteCopies(picks, tasks);
    for (const p of picks) if (p.b.path && r.done.includes(p.n)) goneSet.add(p.b.path);
    if (r.done.length) lib?.done();
    exitSel();
    const said = r.done.length ? t('epSelDeleted', { what: countEpisodes(r.done.length) }) : '';
    if (r.failed.length) toast([said, t('epSelFailed', { what: countEpisodes(r.failed.length) })].filter(Boolean).join(' · '), 'error', 5000); else toast(said);
    void refreshTasks();
  };
  const onSelKey = (e: KeyboardEvent) => {
    if (!sel || !root.isConnected || document.querySelector('.sheet')) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement).tagName)) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') { e.preventDefault(); selAll(); }
    else if (e.key === 'Delete' && sel.size) { e.preventDefault(); void delSel(); }
  };
  window.addEventListener('keydown', onSelKey);
  root.append(selBar);
  const refreshTasks = async () => { tasks = await getEngine().list().catch(() => tasks); const was = ix; reindex(); if (changedStates(was, ix)) soon(); };
  /** The row's chip: what the index says of the episode, in a word or two (its details in the line under the title). */
  const stateChip = (ie: EpInfo | undefined, pc: boolean): HTMLElement | null => {
    const st = ie?.state ?? 'none'; if (st === 'none') return null;
    const P = (p?: number) => `${localDigits(p ?? 0)} %`;
    const text = st === 'downloaded' ? t('epStDownloaded') : st === 'ondisk' ? (pc ? t('epStOnPc') : t('epStOnPhone')) : st === 'partly' ? t('epStPartly', { n: localDigits(ie!.parts?.done ?? 0), m: localDigits(ie!.parts?.total ?? 0) })
      : st === 'downloading' ? (ie!.inBatch ? t('epInBatchPct', { p: P(ie!.pct) }) : t('epStDownloading', { p: P(ie!.pct) })) : st === 'paused' ? t('epStPaused', { p: P(ie!.pct) }) : st === 'queued' ? (ie!.inBatch ? t('epStWaiting') : t('epStQueued')) : t('epStGone');
    return h('span', { class: `ep-chip s-${st}`, title: st === 'gone' ? t('epGoneHint') : undefined }, st === 'downloaded' || st === 'ondisk' ? icon('check') : null, h('span', null, text));
  };
  const detailLine = (ie: EpInfo | undefined): string => {
    const b = ie?.best; if (!b || (ie!.state !== 'downloaded' && ie!.state !== 'ondisk')) return '';
    return [b.quality ?? '', b.group ?? '', b.size ? formatBytes(b.size) : '', ie!.have > 1 ? t('epCopies', { n: localDigits(ie!.have) }) : ''].filter(Boolean).join(' · ');
  };
  const artInto = (pic: HTMLElement, key: string, load: () => Promise<string | null>) => void import('../ui/thumbs').then((T) => T.lazyThumb(pic, key, load, (u) => {
    const img = h('img', { src: u, alt: '', decoding: 'async', onload: () => pic.classList.remove('none'), onerror: (ev: Event) => { (ev.target as HTMLElement).remove(); pic.classList.add('none'); } }); pic.prepend(img);
  }));
  /** A frame of a downloaded episode with no picture from the hosts (the Files thumbnail way: the phone's plugin, Windows' mpv, else the computer's own drawing). */
  const localFrame = async (path: string, name: string): Promise<string | null> => {
    const pl = (await import('../native')).ktPlugin() as unknown as { filesThumb?(o: { path: string; px: number }): Promise<{ url?: string }> } | null;
    if (pl?.filesThumb) return (await pl.filesThumb({ path, px: 240 })).url || null;
    // (Windows: mpv's own frame, never the web view's <video>.)
    const S = await import('../ui/videoStill'); if (S.mpvOnly()) return S.videoStill(path, 240);
    const d = window.kurokawaTools as unknown as { fileUrl?(p: string): Promise<string | null> } | undefined; const u = await d?.fileUrl?.(path);
    return u ? (await import('../ui/thumbs')).drawThumb(u, name, 240) : null;
  };
  // (The episode's download ring: the best release fetched; a tap while it comes, the delete sheet; paused, resumed.
  // Its other releases stay in the row's menu.)
  const ringOf = (n: number, ie: EpInfo | undefined, film?: () => void): EpDlButton => {
    const b = epDlButton(epDl(ie), { ...(film ? { label: true, onDone: film } : {}),
      onStart: () => void downloadBest(n),
      onCancel: () => { const c = ix?.eps.get(n)?.best; if (c) void deleteEp(n, c); },
      onRetry: () => { const id = ix?.eps.get(n)?.best?.taskId; if (!id) { void downloadBest(n); return; } void getEngine().resume(id).catch((er) => toast(String((er as Error).message ?? er), 'error')); } });
    b.dataset.ep = String(n); return b;
  };
  const rowActions = (n: number, aired: boolean, ie: EpInfo | undefined, seen: boolean, noted: boolean, epTitle: string): HTMLElement[] => {
    const st = ie?.state ?? 'none'; const b = ie?.best; const eng = getEngine(); const out: (HTMLElement | null)[] = [];
    if (st === 'downloaded' || st === 'ondisk' || st === 'partly') out.push(iconButton('play', t('play'), () => playEp(n)));
    // (Waiting in a batch, no data yet: never «Play» — its file raised to come first, where the engine lets a file's priority be set.)
    else if (st === 'queued' && ie?.inBatch && b?.taskId && b.fileIdx !== undefined && eng.setFiles) out.push(iconButton('top', t('epFirst'), () => void firstInBatch(b.taskId!, b.fileIdx!)));
    else if (st === 'gone' && aired) out.push(iconButton('refresh', t('epDownloadAgain'), () => torrentSheet(a!, n)));
    else if (aired || st !== 'none') out.push(ringOf(n, ie));
    // (A computer's wider row: watching it now — not a file still waiting in its batch —, the review and «seen» beside; a phone keeps them in the row's menu.)
    if (aired && st !== 'downloaded' && st !== 'ondisk' && st !== 'partly' && !(st === 'queued' && ie?.inBatch)) { const x = iconButton('play', t(sameBatch(`anime:${a!.id}`, 1, n) ? 'watchSameBatch' : 'epWatchNow'), () => playEp(n)); x.classList.add('ep-wide'); out.push(x); }
    if (aired) { const x = iconButton('more', t('reviewThisEp'), () => openNote(n)); x.replaceChildren(reviewIcon()); x.classList.add('ep-note-btn', 'ep-wide'); if (noted) { x.classList.add('on'); x.setAttribute('aria-pressed', 'true'); } out.push(x); }
    { const e = a!.entry; const x = iconButton(seen ? 'check' : 'circle', seen ? t('animeSeen') : t('animeMarkSeen'), () => (seen && e ? unmark(e, n) : void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: seen ? n - 1 : n, ...(n === a!.episodes && !seen ? { status: 'COMPLETED', completedAt: al.today() } : {}) }, e))); x.classList.add('ep-wide'); out.push(x); }
    if (aired) out.push(iconButton('more', t('epRowMenu'), (ev) => rowMenu(n, epTitle, ie, seen, ev, noted)));
    return out.filter((x): x is HTMLElement => !!x);
  };
  /** One episode's row: its picture (lazy, fixed 16:9, blurred until watched when spoilers are hidden), title, state, date and length, one bar of its own, one group of buttons. */
  const epRow = (n: number, aired: boolean, ie: EpInfo | undefined, at: number | undefined, st0: { title: string; thumbnail?: string } | undefined, df: { format: (d: Date) => string }, now: number, pc: boolean): HTMLElement => {
    const e = a!.entry; const seen = !!e && n <= e.progress; const ar = art.get(n);
    // (No AniList entry for this show: Simkl's count of watched episodes marks the rows — shown only; the row's own
    // «seen» button still writes AniList from where AniList is.)
    const skSeen = !e && n <= skProg; const shownSeen = seen || skSeen; const upTo = e ? e.progress : skProg;
    const filler = fillers.has(n); const noted = notes.some((x) => !x.review && x.ep === n);
    const mask = EL.maskOf(shownSeen, n === Math.max(1, upTo + 1)); const spoil = mask.thumb;
    const p = prog.get(String(n));
    const name = INF.nameOf(ar, st0?.title);
    const epTitle = name ? t('epTitleN', { n: localDigits(n, 'prose'), title: name }) : t('episodeN', { n });
    const st = ie?.state ?? 'none';
    const pic = h('span', { class: 'ep-pic none' }, h('b', { class: 'ep-pic-n' }, localDigits(n, 'prose')), h('span', { class: 'ep-tick', 'aria-hidden': 'true' }, icon('check')));
    const url = INF.picOf(ar, st0?.thumbnail);
    if (url) artInto(pic, `u:${url}`, async () => url);
    else if ((st === 'downloaded' || st === 'ondisk') && ie?.best?.path) { const b = ie.best; artInto(pic, `ep:${b.path}:${b.size}`, () => localFrame(b.path!, b.name)); }
    const runtime = ar?.runtime || a!.duration || 0;
    const when = at ? (aired ? df.format(new Date(at * 1000)) : fmtUntil(at - now)) : ar?.airdate && aired ? df.format(new Date(ar.airdate)) : aired ? t('animeAired') : t('animeNotYet');
    const det = detailLine(ie);
    const pw = EL.progressWords(p, undefined, shownSeen);
    // (A phone's line holds one of them whole: the file's details, else what was watched of it, else its date and length.)
    const facts = det ? (pc ? `${det} · ${when}` : det) : [when, runtime ? t('minShort', { n: localDigits(runtime) }) : ''].filter(Boolean).join(' · ');
    const line2 = pc ? [facts, pw].filter(Boolean).join(' · ') : det || pw || facts;
    EL.watchBar(pic, p, shownSeen);
    const bar = ie && (st === 'downloading' || st === 'paused') ? h('div', { class: 'task-bar thin ep-prog' + (st === 'paused' ? ' paused' : '') }, h('i', { style: { width: `${Math.max(2, ie.pct ?? 0)}%` } })) : null;
    const row = h('div', { class: 'ep-row' + (shownSeen ? ' seen' : '') + (skSeen ? ' sk-seen' : '') + (aired ? '' : ' future') + (st === 'downloaded' || st === 'ondisk' ? ' have' : ''), dataset: { ep: String(n), state: st }, role: aired ? 'button' : undefined, tabindex: aired ? '0' : undefined,
      onclick: (ev: Event) => {
        // (Selecting: a tap picks; on a computer Ctrl/⌘+click picks — and starts the selection —, Shift+click picks a run.)
        const me = ev as MouseEvent; if (sel || ((me.ctrlKey || me.metaKey) && pcNow())) { ev.preventDefault(); toggleEp(n, !!sel && me.shiftKey); return; }
        if (!aired || (ev.target as Element).closest('button')) return; episodeSheet(a!, n, mask.title && !row.classList.contains('revealed') ? t('episodeN', { n }) : epTitle, spoil && !row.classList.contains('revealed') ? undefined : url, () => draw(), noted, () => openNote(n), () => INF.episodeAbout(ar, shownSeen, n === Math.max(1, upTo + 1), row.classList.contains('revealed'))); } },
      pic,
      h('span', { class: 'grow ep-text' }, h('span', { class: 'ep-title' }, h('span', { class: 'ep-name', dir: 'auto' }, epTitle), filler ? h('span', { class: 'ep-badge filler' }, t('filler')) : null, noted ? h('span', { class: 'ep-badge note ep-narrow', title: t('noteEditEp') }, reviewIcon()) : null), h('span', { class: 'ep-line2' }, stateChip(ie, pc), h('small', { class: 'src ep-when', dir: 'auto' }, line2)), bar),
      h('span', { class: 'ep-actions' }, ...rowActions(n, aired, ie, seen, noted, epTitle)));
    EL.maskRow(row, mask);
    // (Held on a phone: a downloaded episode starts the selection with it; while selecting, a hold picks too.)
    if (aired) onLongPress(row, (ev) => { if (sel || (!pcNow() && canSel(n))) { toggleEp(n); return; } rowMenu(n, epTitle, ie, seen, ev, noted); });
    return row;
  };
  /** The row's menu (held, or its «more» button): play, play with, download another version, delete its file, show it in Files, mark it watched. */
  const rowMenu = (n: number, title: string, ie: EpInfo | undefined, seen: boolean, at: Event | undefined, noted: boolean) => {
    const sh = openSheet(`${titleOf(a!)} · ${t('episodeN', { n })}`, t('close'), { at }); sh.el.classList.add('ep-menu');
    sh.body.append(h('p', { class: 'src menu-sub', dir: 'auto' }, title));
    const M = menuCards(sh); const top = M.card(), file = M.card(), marks = M.card(), last = M.card(); const { row, tile } = top;
    const st = ie?.state ?? 'none'; const b = ie?.best; const local = st === 'downloaded' || st === 'ondisk' || st === 'partly'; const eng = getEngine();
    // (Play only for a complete file; a file still coming is «Stream» — played while it comes — where the engine streams.)
    const coming = st === 'downloading' || st === 'paused' || st === 'queued';
    if (local) tile('play', t('play'), () => playEp(n)); else if (coming) { if (eng.streamUrl) tile('play', t('epStream'), () => playEp(n)); } else { const same = sameBatch(`anime:${a!.id}`, 1, n); tile('play', t(same ? 'watchSameBatch' : 'epWatchNow'), () => playEp(n)); }
    if (st === 'queued' && ie?.inBatch && b?.taskId && b.fileIdx !== undefined && eng.setFiles) row('top', t('epFirst'), () => void firstInBatch(b.taskId!, b.fileIdx!));
    if (local && b?.path && b.state === 'done') row('external', t('epPlayWith'), () => void playWith(b.path!, b.name, n));
    if (st === 'downloading' && b?.taskId) tile('pause', t('pause'), () => void eng.pause(b.taskId!));
    if (st === 'paused' && b?.taskId) tile('download', t('resume'), () => void eng.resume(b.taskId!));
    if (st === 'none') tile('download', t('epDownloadBest'), () => void downloadBest(n));
    if (st === 'gone') tile('refresh', t('epDownloadAgain'), () => void torrentSheet(a!, n));
    tile('magnet', local ? t('epAnotherVersion') : t('epChoose'), () => void torrentSheet(a!, n));
    { const q = { kind: 'anime' as const, mid: String(a!.id), name: titleOf(a!), ...(a!.cover ? { poster: a!.cover } : {}), season: 1, episode: n }; tile('list', isQueued(q) ? t('queueRemove') : t('queueAdd'), () => void import('../library/queuePlay').then((P) => P.toggleQueued(q))); }
    if (streams && !local) row('globe', t('streamWatch'), () => void import('./animeStream').then((m) => m.streamSheet(a!, n)));
    { const e = a!.entry; const set = (to: number) => void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: to }, e); marks.row(seen ? 'circle' : 'check', seen ? t('epMarkUnseen') : t('animeMarkSeen'), () => set(seen ? n - 1 : n)); if (!seen && n > 1) marks.row('checkAll', t('epMarkUpTo', { n: localDigits(n) }), () => set(n), { act: 'check' }); }
    marks.row('note', noted ? t('noteEditEp') : t('noteWriteEp'), () => openNote(n));
    { const hid = EL.hiddenOf(`al:${id}`).has(`1:${n}`); marks.row(hid ? 'eye' : 'eyeOff', hid ? t('epUnhide') : t('epHide'), () => { EL.setHidden(`al:${id}`, 1, n, !hid); draw(); }); }
    if (b?.path && b.state !== 'gone') { const p = b.path; const cut = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')); file.row('folder', t('epShowInFiles'), () => navigate(`/files?p=${encodeURIComponent(p.slice(0, cut))}&f=${encodeURIComponent(p.slice(cut + 1))}`)); }
    if (b?.taskId) file.row('info', t('details'), () => navigate(`/task/${encodeURIComponent(b.taskId!)}`));
    if (b && (local || st === 'downloading' || st === 'paused') && b.state !== 'gone') last.row('trash', t('epDeleteFile'), () => void deleteEp(n, b), { danger: true });
  };
  /** A batch's file raised to come first (priority high; the others as they were). */
  const firstInBatch = async (taskId: string, fileIdx: number) => {
    const x = taskOf(taskId); const eng = getEngine(); if (!x || !eng.setFiles) return;
    try { await eng.setFiles(taskId, x.files.map((f) => (f.index === fileIdx ? 2 : f.priority === 2 ? 1 : f.priority) as 0 | 1 | 2)); if (x.state === 'paused') await eng.resume(taskId); } catch (er) { toast(String((er as Error).message ?? er), 'error'); }
    void refreshTasks();
  };
  const downloadBest = async (n: number) => {
    const { findBest } = await import('../anime/watch'); toast(t('watchFinding')); const best = await findBest(a!, n); if (!best) { toast(t('watchNone'), 'error'); return; }
    const { addFor } = await import('../anime/auto'); const tk = await addFor({ ...a!, title: titleOf(a!) } as Anime, best, n); void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, best.title)); void refreshTasks();
  };
  const draw = () => {
    if (!a) return; began();
    const s = getSettings();
    (title.firstChild as HTMLElement).textContent = titleOf(a);
    const now = Date.now() / 1000;
    const fromSchedule = Math.max(0, ...(a.schedule ?? []).filter((x) => x.airingAt <= now).map((x) => x.episode));
    const airedCount = a.status === 'FINISHED' ? a.episodes ?? Math.max(fromSchedule, a.entry?.progress ?? 0) : a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'NOT_YET_RELEASED' ? 0 : Math.max(fromSchedule, a.episodes ?? 0);
    const total = a.episodes ?? Math.max(airedCount, a.entry?.progress ?? 0);
    const film = a.format === 'MOVIE'; const e = a.entry;
    const facts = [a.format ? fmtFormat(a.format) : '', a.season ? `${t(({ WINTER: 'seasonWinter', SPRING: 'seasonSpring', SUMMER: 'seasonSummer', FALL: 'seasonFall' } as const)[a.season])} ${localDigits(a.seasonYear ?? '')}` : a.seasonYear ? localDigits(a.seasonYear) : '', a.episodes && !film ? countEpisodes(a.episodes) : '', a.duration ? t(film ? 'minShort' : 'minutesEach', { n: film ? localDigits(a.duration) : a.duration }) : ''];
    const headNow = JSON.stringify([titleOf(a), facts, a.studio, a.studioId, a.color, a.banner, coverOf(a), a.nextAiring, a.isAdult, a.score, a.genres, dubOf(a.id), INF.titleLine(a, info, titleOf(a))?.textContent]);
    const head = headEl && headOf === headNow ? headEl : h('section', { class: 'anime-head', style: a.color ? { '--cover-color': a.color } : undefined },
      a.banner ? PIC.tapOpens(h('img', { class: 'anime-banner', src: a.banner, alt: '' }), PIC.openAt(shots, a.banner, () => titleOf(a!))) : coverOf(a) ? h('img', { class: 'anime-banner soft', src: coverOf(a), alt: '' }) : null,
      h('div', { class: 'anime-head-row' }, h('div', { class: 'cover-box' }, h('button', { type: 'button', class: `anime-cover big cover-btn${coverOf(a) ? ' sp-open' : ''}`, 'aria-label': coverOf(a) ? t('tmGallery') : t('coverTitle'), onclick: coverOf(a) ? PIC.openAt(shots, coverOf(a), () => titleOf(a!)) : changeCover }, coverOf(a) ? h('img', { src: coverOf(a), alt: '' }) : icon('film')),
        h('button', { type: 'button', class: 'cover-edit', title: t('coverTitle'), 'aria-label': t('coverTitle'), onclick: changeCover }, icon('pen'))),
        h('div', { class: 'anime-head-text' }, h('h2', { dir: 'auto' }, titleOf(a)), INF.titleLine(a, info, titleOf(a)), TH.factsLine([...facts, a.studio && a.studioId ? h('a', { class: 'studio-link', href: `#/anime/studio/${a.studioId}?name=${encodeURIComponent(a.studio)}` }, a.studio) : a.studio]),
          TH.genresLine(ratingValue(a.score, 100) ? TH.starLine(ratingValue(a.score, 100)!) : null, animeWords(a.genres, getSettings().animeAdult).slice(0, 5).map((w) => tagChip(w, 'th-genre'))),
          a.nextAiring ? h('p', { class: 'anime-next', dataset: { at: String(a.nextAiring.airingAt), ep: String(a.nextAiring.episode) } }, icon('clock'), h('span', { class: 'until' }, t('animeNextEp', { n: a.nextAiring.episode, t: fmtUntil(a.nextAiring.airingAt - now) }))) : null,
          dubLine(a.id, fmtUntil),
          a.isAdult ? advisoryLine(t('animeAdultAdvisory')) : null)));
    headEl = head; headOf = headNow;
    // The list entry: in a sheet at «My list», and in a wide window beside the episodes.
    const track = e && TH.wide.matches ? h('section', { class: 'card anime-track' }, h('h3', null, t('tracking')), ...trackLines(total)) : null;
    if (trackAt?.isConnected) { if (e) trackAt.replaceChildren(...trackLines(total)); else trackShut?.(); }
    // Synopsis
    const syn = TH.synopsis(`al:${a.id}`, INF.aboutOf(a, info)?.replace(/\r/g, '').replace(/[ \t]*\n(?:[ \t]*\n)+/g, '\n\n').trim(), a.titleNative && a.titleNative !== titleOf(a) ? [[t('alTitleNative'), a.titleNative]] : []);
    // Episodes — each row's state from the episode index (anime/epIndex.ts): one source for single downloads,
    // batches (each episode by its own file), the disk and files gone from it.
    const eps: HTMLElement[] = [];
    const sched = new Map((a.schedule ?? []).map((x) => [x.episode, x.airingAt]));
    // (An episode of another year says its year, as a series' does.)
    const dfNear = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short' }), dfFar = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' }), thisYear = new Date().getFullYear();
    const df = { format: (d: Date) => (d.getFullYear() === thisYear ? dfNear : dfFar).format(d) };
    // (A streaming site's picture only when its title's own number says which episode it is — never by its place in the list.)
    const stream = (a.streaming ?? []).map((x) => ({ n: Number(/\b(?:Episode|Ep\.?|E)\s*(\d+)/i.exec(x.title)?.[1] ?? NaN), ...x }));
    const list = total || airedCount;
    const PAGE = 100; const pages = Math.ceil(list / PAGE);
    const half = stopped(); const nextUp = Math.min(list, Math.max(1, half ?? (e?.progress ?? 0) + 1));
    if (range < 0) range = Math.floor((nextUp - 1) / PAGE);
    const newest = EL.epSort() === 'newest'; const order = <T,>(xs: T[]): T[] => (newest ? xs.reverse() : xs);
    // (A search looks through every episode, past the hundred-episode pages.)
    const from = pages > 1 && !query ? range * PAGE + 1 : 1; const to = pages > 1 && !query ? Math.min(list, (range + 1) * PAGE) : list;
    const hid = EL.hiddenOf(`al:${a.id}`); let matched = 0;
    const nameOf = (n: number) => INF.namesOf(art.get(n), stream.find((x) => x.n === n)?.title);
    aired0 = airedCount; reindex();
    const had = ix ? haveSet(ix) : new Set<number>();
    const pc = document.documentElement.classList.contains('pc');
    for (let n = from; n <= to; n++) {
      const aired = n <= airedCount || a.status === 'FINISHED';
      const ie = ix?.eps.get(n); const st = ie?.state ?? 'none';
      if (filter === 'have' && st !== 'downloaded' && st !== 'ondisk') continue;
      if (filter === 'missing' && (!aired || had.has(n))) continue;
      if (query && !matchEp(query, n, nameOf(n))) continue;
      const isHid = hid.has(`1:${n}`); if (isHid && !showHidden) continue;
      const rowEl = epRow(n, aired, ie, sched.get(n), stream.find((x) => x.n === n), df, now, pc);
      if (isHid) rowEl.classList.add('hidden-ep');
      eps.push(rowEl); matched++;
    }
    order(eps); search.setCount(query ? matched : null);
    // (The show's count of what is here — said once something is.)
    const sum = ix?.summary; const missing = ix ? missingEps(ix, 1, Math.max(0, airedCount)) : [];
    // (The show's episode downloads, one menu: the season (what is missing), the unwatched ones of it, a range by hand,
    // new episodes as they air.)
    const openSeason = () => void import('./seasonPackSheet').then((m) => m.seasonPackSheet(a!, { oneByOne: () => rangeSheet(a!, 1, Math.max(1, airedCount)), onDone: () => draw() }));
    const dlMenu = () => {
      const want = ix ? missingEps(ix, 1, Math.max(0, airedCount)) : Array.from({ length: Math.max(0, airedCount) }, (_, i) => i + 1);
      const prog = a!.entry?.progress ?? 0; const unseen = want.filter((n) => n > prog); const next = Math.max(1, airedCount + 1);
      return { pending: want.length, onSeason: openSeason, onRelease: () => void torrentSheet(a!, 0),
        unwatched: unseen.length, onUnwatched: () => rangeSheet(a!, unseen[0], unseen[unseen.length - 1], true),
        onChoose: () => airedCount < 1 ? rangeSheet(a!, 1, 1) : void import('./stagesAddEpisodes').then((m) => m.addAnime(a!, airedCount, { at: unseen[0] ?? want[0], pending: new Set(want), tasks, quality: ruleOf(a!.id)?.resolution, group: ruleOf(a!.id)?.group }, { one: (n) => rangeSheet(a!, n, n, true, true), range: (x, y) => rangeSheet(a!, x, y, true, true), all: openSeason, ask: (x, y) => rangeSheet(a!, x, y, true) })),
        ...(a!.status === 'RELEASING' || a!.status === 'NOT_YET_RELEASED' ? { auto: { on: !!ruleOf(a!.id)?.enabled, options: () => ruleSheet(a!, next, () => draw()),
          set: (on: boolean) => { if (!on) { dropRule(a!.id); toast(t('autoOff')); draw(); return; } saveRule(defaultRule(a!, next)); startAuto(); toast(t('autoOn')); draw(); void checkRules(false); } } } : {}) };
    };
    const summary = sum && (sum.downloaded || sum.downloading) && list && !film ? h('p', { class: 'ep-summary src', role: 'status' },
      [t('epSumDownloaded', { n: localDigits(sum.downloaded, 'prose'), m: localDigits(Math.max(sum.total, airedCount), 'prose') }), sum.downloading ? t('epSumDownloading', { n: localDigits(sum.downloading, 'prose') }) : ''].filter(Boolean).join(' · ')) : null;
    const hidCount = [...hid].filter((k) => Number(k.split(':')[1]) <= list).length;
    // (The list's choices, and what else there is to do with the show's episodes.)
    const setGrid = (on: boolean) => { grid = on; try { localStorage.setItem(GRID_KEY, grid ? '1' : '0'); } catch { /* none */ } draw(); };
    const choices = (ev: Event) => TH.epFilterSheet(ev, { changed: draw, show: { get: () => filter, set: (v) => { filter = v; draw(); } }, hidden: { n: hidCount, get: () => showHidden, set: (v) => { showHidden = v; draw(); } }, ...(pc ? { view: { grid: () => grid, set: setGrid } } : {}),
      rows: (c) => {
        const at = a!.entry; if (airedCount > (at?.progress ?? 0)) c.row('checkAll', t('tvSeasonSeen'), () => void saveEntry({ ...(at ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: airedCount, ...(airedCount === a!.episodes ? { status: 'COMPLETED', completedAt: al.today() } : {}) }, at), { act: 'season-seen' });
        if (airedCount > 1) c.row('shuffle', t('randomEpisode'), () => randomPick(), { cls: 'ep-random' });
      } });
    const seenTo = e ? e.progress : skProg;
    const goesOn = stopped() ?? seenTo + 1; // (the tall bar is the episode «Continue» plays)
    const strip = query || film ? null : TH.seasonStrip(Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i).map((n) => ({ key: String(n), label: t('episodeN', { n: localDigits(n, 'prose') }), seen: n <= seenTo, share: prog.get(String(n))?.ratio, have: ['downloaded', 'ondisk'].includes(ix?.eps.get(n)?.state ?? ''), aired: n <= airedCount || a!.status === 'FINISHED', next: n === goesOn })), jump);
    const extras = ix?.extras.length ? h('details', { class: 'ep-extras' }, h('summary', null, t('epExtras', { n: localDigits(ix.extras.length, 'prose') })),
      ...ix.extras.map((x) => h('div', { class: 'ep-extra-row' }, h('span', { class: 'grow', dir: 'auto' }, x.name), x.done && (x.path || x.taskId) ? iconButton('play', t('play'), () => void playExtra(x)) : null))) : null;
    const listBox = h('div', { class: 'ep-list' + (grid && pc ? ' ep-grid' : '') }, ...eps, ...(!eps.length && list ? [h('p', { class: 'hint' }, t('epFilterEmpty'))] : []));
    const heading = [fr ? TH.headingPick('ep-season-pick', t('franchiseSeasonsHint'), fr.map((x, i): [string, string, undefined, string] => [String(x.id), t('tvSeasonN', { n: localDigits(i + 1) }), undefined, x.year ? `${x.title} · ${localDigits(x.year)}` : x.title]), String(a.id), (v) => { if (v !== String(a!.id)) navigate(`/anime/${v}`); }) : h('h3', null, t('episodes')),
      pages > 1 && !query ? TH.headingPick('ep-range-pick', t('episodes'), Array.from({ length: pages }, (_, i): [string, string] => [String(i), `${localDigits(i * PAGE + 1, 'prose')}–${localDigits(Math.min(list, (i + 1) * PAGE), 'prose')}`]), String(range), (v) => { range = Number(v); draw(); }) : null];
    // (A film's one «episode» is the head's button; its card only for what else came with it.)
    const more = [INF.specialsBox(info, spcOpen), extras];
    const epsSec = film && list <= 1 ? (more.some(Boolean) ? h('section', { class: 'card anime-episodes' }, ...more) : null) : h('section', { class: 'card anime-episodes' },
      TH.epToolsLine({ heading, sub: summary, search: list > 1 ? search : null, filter: list > 1 ? { on: filter !== 'all' || showHidden || newest, open: choices } : null }),
      list > 1 ? search.el : null, strip, listBox, ...more, ...(!list ? [h('p', { class: 'hint' }, t('animeNotYet'))] : []));
    TH.setActions(head, actions(film, total, airedCount, dlMenu));
    // Relations, links
    const rel = a.relations?.filter((r) => ['PREQUEL', 'SEQUEL', 'SIDE_STORY', 'PARENT', 'ALTERNATIVE', 'SPIN_OFF', 'SOURCE', 'ADAPTATION'].includes(r.relation) && r.format !== 'MANGA' && r.format !== 'NOVEL') ?? [];
    const relSec = rel.length ? h('section', { class: 'card' }, h('h3', null, t('animeRelations')), h('div', { class: 'chips' }, ...rel.map((r) => titleMenu(h('button', { type: 'button', class: 'chip', onclick: () => navigate(`/anime/${r.id}`) }, h('small', null, relName(r.relation)), ' ', h('span', { dir: 'auto' }, r.title)), animeItem(r))))) : null;
    const links = [...(a.links ?? []).filter((l) => l.type === 'STREAMING').slice(0, 6), { site: 'AniList', url: a.url }, ...(a.idMal ? [{ site: 'MyAnimeList', url: `https://myanimelist.net/anime/${a.idMal}` }] : []), ];
    const linkSec = h('section', { class: 'card' }, h('h3', null, t('animeLinks')), h('div', { class: 'chips' }, ...links.map((l) => h('a', { class: 'chip', href: l.url, target: '_blank', rel: 'noopener' }, icon('external'), l.site))));
    const notesSec = NV ? NV.notesCard(a, notes, notesChanged) : null;
    const awardsSec = AWU ? AWU.awardsCard(a) : null;
    // (The sections in the profile's order, those it hid left out — library/detailLayout.ts; the head always first.)
    // (Simkl's score, rating and list for this anime by its MAL and AniList ids — views/trackTitle.ts —, when Simkl's application values are here.)
    if (trk === undefined) { trk = null; const aa = a; if (hasTrackers()) void import('./trackTitle').then((x) => { if (a !== aa) return; const by = { anilist: aa.id, ...(aa.idMal ? { mal: aa.idMal } : {}) }; trk = x.trackCard({ type: aa.format === 'MOVIE' ? 'movie' : 'series', name: titleOf(aa), anime: true, ...by }); if (trk) soon();
      void x.simklWatchedCount(by).then((n) => { if (a === aa && !gone && n !== skProg) { skProg = n; soon(); } }); }); }
    // (Every section by a name of what it is — the further parts' too (views/animeMore.ts) — so a reordered page keeps
    // each where the profile put it, and one it never placed beside its neighbours. The sheet lists those this show has.)
    const own: Record<string, HTMLElement | null> = { track, trk: trk ?? null, syn, awards: awardsSec, eps: epsSec, pics: picRow(shots()), notes: notesSec, rel: relSec, links: linkSec };
    // (Where the series was left weeks ago: views/recap.ts, one for as long as the page is open.)
    rcp ??= recapSlot({ anilistId: a.id }, { more: (r) => (a?.entry?.progress ?? 0) <= r.episode && (!a?.episodes || r.episode < a.episodes), none: () => { if (!gone) draw(); } });
    place = () => {
    const secs: [string, HTMLElement | null][] = [['syn', own.syn], ['eps', own.eps], ['track', own.track], ['trk', own.trk], ['awards', own.awards], ...(MORE?.top ?? []), ['pics', own.pics], ['notes', own.notes], ...(MORE?.ready ? [] : [['rel', own.rel] as [string, HTMLElement | null]]), ...(MORE?.bottom ?? []), ['links', own.links]];
    const named: Record<string, string> = { track: t('tracking'), trk: t('trkTitle'), syn: t('animeSynopsis'), awards: t('awardsTitle'), eps: t('episodes'), pics: t('tmGallery'), notes: t('notesTitle'), rel: t('animeRelations'), links: t('animeLinks') };
    // («more» is no section of its own: it says why others are missing.)
    const listed = secs.filter(([k, el]) => !!el && k !== 'more').map(([k]): [string, string] => [k, named[k] ?? MORE?.name(k as import('./animeMore').MoreKey) ?? k]);
    arrange = () => void import('./detailLayoutSheet').then((m) => m.detailLayoutSheet('anime', listed, draw, secs.map(([k]) => k).filter((k) => k !== 'more')));
    // (Those already in place are not touched: a row scrolled sideways, a picture shown, stay as they are. A wide window
    // has what is known of the show beside its episodes.)
    const shown = arrangeSections('anime', secs); const beside = new Set<HTMLElement | null>(TH.wide.matches ? secs.filter(([k]) => SIDE.has(k)).map(([, el]) => el) : []); const side = shown.filter((x) => beside.has(x));
    EL.keepHeights(body, () => {
      if (!side.length || side.length === shown.length) { TH.putIn(body, [net, head, rcp!, ...shown]); return; }
      const cols = body.querySelector<HTMLElement>(':scope > .th-cols') ?? TH.columns([], []);
      TH.putIn(cols.children[0], shown.filter((x) => !beside.has(x))); TH.putIn(cols.children[1], side); TH.putIn(body, [net, head, rcp!, cols]);
    });
    };
    place();
    paintSel();
    // (Opened at the next episode — once; never over a row the player asked to show, or while searching.)
    if (!query && !pending('kt.anime.focusEp') && !a.mirror) auto.go(((n) => (n ? `.ep-row[data-ep="${n}"]` : null))(scrollTarget(e?.progress || half ? nextUp : null, 1)));
    auto.again();
  };
  /* ---------- the title's actions ---------- */
  let arrange: () => void = () => undefined; let trackAt: HTMLElement | null = null; let trackShut: (() => void) | null = null;
  const changeCover = () => void import('./animeNotes').then((m) => m.coverSheet(a!, () => draw()));
  /** The list brought to an episode: what hides it — a search, a choice, another hundred — let go first. */
  const jump = (k: string) => {
    const at = () => body.querySelector<HTMLElement>(`.ep-row[data-ep="${k}"]`);
    if (!at()) { filter = 'all'; query = ''; search.input.value = ''; search.el.classList.remove('has'); range = Math.floor((Number(k) - 1) / 100); if (EL.hiddenOf(`al:${id}`).has(`1:${k}`)) showHidden = true; draw(); }
    TH.showRow(at());
  };
  /** The episode stopped in the middle, if that is where the show was left. */
  const stopped = (): number | null => { const seen = a?.entry?.progress ?? skProg; const k = stoppedAt(prog, (x) => Number(x) <= seen); return k ? Number(k) : null; };
  // («Watch» first — the next episode, or the film —, then four: the list, the download, the rating, more.)
  const actions = (film: boolean, total: number, airedCount: number, dlMenu: () => Parameters<typeof openEpMenu>[0]): HTMLElement => {
    const e = a!.entry; const seen = e?.progress ?? skProg; const last = Math.max(airedCount, a!.status === 'FINISHED' ? total : 0);
    // (All seen: the last one out while more are to come, else the first.)
    const done = last > 0 && seen >= last; const half = film || done ? null : stopped(); const n = film ? 1 : half ? half : done ? (a!.status === 'FINISHED' ? 1 : last) : seen + 1; const share = done ? 0 : prog.get(String(n))?.ratio ?? 0;
    const word = done ? t('watchAgain') : share > 0.01 || (!film && seen > 0) ? t('resumeContinue') : t('tvWatch');
    const go: TH.WatchAct | null = last ? { label: film ? word : `${word} · ${t('episodeN', { n: localDigits(n, 'prose') })}`, hint: sameBatch(`anime:${a!.id}`, 1, n) ? t('watchSameBatch') : undefined, share, run: () => playEp(n) } : null;
    let dl: HTMLElement;
    if (film) { dl = ringOf(1, ix?.eps.get(1), () => rowMenu(1, titleOf(a!), ix?.eps.get(1), seen > 0, undefined, false)); dl.classList.add('th-act'); }
    else { const on = !!ruleOf(a!.id)?.enabled; dl = TH.actButton(`ep-dl-menu${on ? ' on' : ''}`, 'download', t('epDlStart'), (ev) => openEpMenu(dlMenu(), ev, dl), { menu: true, say: on ? t('epMenuAutoOn') : t('epMenuTitle') }); dl.setAttribute('aria-expanded', 'false'); }
    const score = e?.score ? localDigits(e.score) : '';
    return TH.actionsBox(go, [
      TH.actButton('wl-btn', 'bookmark', e ? statusName(e.status) : t('animeMyList'), () => (e ? trackSheet() : void import('./libActions').then((m) => m.addAnime(itemOf(a!)))), { on: !!e, say: e ? `${t('tracking')} · ${statusName(e.status)}` : t('libAddTo') }),
      dl,
      TH.actButton('rate-btn', 'star', !score ? t('rateIt') : scoreOf10() ? t('rateOutOf', { n: score }) : score, () => scoreSheet(), { on: !!score, say: score ? t('rateYoursN', { n: score }) : t('rateIt') }),
      TH.actButton('tv-more-btn', 'more', t('more'), (ev) => moreMenu(film, airedCount, ev), { menu: true }),
    ], film ? 'tv-movie' : '');
  };
  /** Everything else that is done with the show, in one menu. */
  const moreMenu = (film: boolean, airedCount: number, ev: Event): void => {
    const x = a!; const name = titleOf(x); const sh = openSheet(name, t('close'), { at: ev }); sh.el.classList.add('tv-more-menu'); const M = menuCards(sh); const top = M.card(), tell = M.card(), last = M.card(); const list = x.episodes ?? airedCount;
    { const q = { kind: 'anime' as const, mid: String(x.id), name, ...(x.cover ? { poster: x.cover } : {}) }; const on = isQueued(q); top.tile('list', on ? t('queueInQueue') : t('queueAdd'), () => void import('../library/queuePlay').then((P) => { P.toggleQueued(q); draw(); }), { on, cls: 'queue-btn' }); }
    // (The show's subtitles: its pack — a folder or an archive, each episode's file loaded when it plays — and the search.)
    top.tile('subtitles', t('navSubs'), () => void import('./subPackSheet').then((m) => m.packSheet({ key: `al:${x.id}`, title: name, anilistId: x.id, lengths: list ? { '': list } : undefined })), { cls: 'subs-btn' });
    // (The trailer plays in the app — views/trailer.ts —, or opens on YouTube without the Video add-on.)
    if (x.trailer?.site === 'youtube') { const tr = x.trailer.id; top.tile('play', t('tvTrailer'), () => void import('./trailer').then((T) => T.playTrailer(tr, name)), { cls: 'trailer-btn' }); }
    if (film) {
      top.row('magnet', t('epChoose'), () => void torrentSheet(x, 0), { sub: t('epChooseHint'), cls: 'th-choose' });
      if (airedCount) { const e = x.entry; const seen = (e?.progress ?? 0) > 0; top.row(seen ? 'circle' : 'check', seen ? t('epMarkUnseen') : t('animeMarkSeen'), () => (seen && e ? unmark(e, 1) : void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: 1, status: 'COMPLETED', completedAt: al.today() }, e)), { act: 'seen' });
        top.row('note', notes.some((n) => !n.review && n.ep === 1) ? t('noteEditEp') : t('noteWriteEp'), () => openNote(1)); }
    }
    top.row('bookmarkAdd', t('colAddTo'), () => void import('./libraryUi').then((m) => m.addToCollectionSheet({ kind: 'anime', id: String(x.id), name, poster: x.cover, year: x.seasonYear ? String(x.seasonYear) : undefined, rating: x.score ? (x.score / 10).toFixed(1) : undefined })), { cls: 'col-add-btn' });
    if (!film) tell.put(alertSwitch({ id: String(x.id), name, kind: 'anime', poster: x.cover, keys: () => Array.from({ length: Math.max(0, airedCount) }, (_, i) => `1:${i + 1}`) }));
    last.row('images', t('coverTitle'), () => changeCover(), { act: 'cover' });
    if (x.url) last.row('copy', t('copyLink'), () => void navigator.clipboard?.writeText(x.url!).then(() => toast(t('copied'))).catch(() => undefined));
    last.row('layout', t('dlayOpen'), () => arrange(), { cls: 'dl-open' });
  };
  /** What the list says of the show: its status, how far it was watched, MyAnimeList's own, taken off the list. */
  const trackLines = (total: number): HTMLElement[] => {
    const x = a!; const e = x.entry; const line = (label: string, el: HTMLElement) => h('div', { class: 'track-line' }, h('span', { class: 'grow' }, label), el);
    const out: HTMLElement[] = [h('div', { class: 'track-row' },
      line(t('animeStatus'), pickButton(t('animeStatus'), al.AL_STATUSES.map((st) => [st, statusName(st)] as [al.AlStatus, string]), e?.status ?? 'CURRENT', (v) => void saveEntry({ ...(e ?? { progress: 0, score: 0 }), status: v, ...(v === 'COMPLETED' && x.episodes ? { progress: x.episodes, completedAt: e?.completedAt ?? al.today() } : {}), ...(v === 'CURRENT' && !e?.startedAt ? { startedAt: al.today() } : {}) }, e), t('close'))),
      line(t('episodes'), h('div', { class: 'progress-ctl' }, iconButton('minus', t('less'), () => { if (e && e.progress > 0) void saveEntry({ ...e, progress: e.progress - 1 }, e).then((r) => { if (r?.progress === e.progress - 1) malRewind(e.progress - 1); }); }), h('span', { class: 'progress-num' }, `${localDigits(e?.progress ?? 0, 'prose')}${total ? ` / ${localDigits(total, 'prose')}` : ''}`), iconButton('plus', t('more'), () => void saveEntry({ ...(e ?? { status: 'CURRENT', progress: 0, score: 0, startedAt: al.today() }), progress: (e?.progress ?? 0) + 1 }, e)))))];
    // (H18b) The show on MyAnimeList's list: add, status, score, remove (views/animeMal.ts; signed in there only).
    if (x.idMal && malOn()) { const mb = h('div', { class: 'mal-track', hidden: true }); out.push(mb); const idMal = x.idMal; const name = titleOf(x); void import('./animeMal').then((m) => m.malTrackRow(mb, idMal, name)); }
    if (!al.linked()) out.push(h('p', { class: 'hint track-hint' }, t('libSignIn'), ' ', h('button', { type: 'button', class: 'btn text small', onclick: () => void import('./anilistLink').then((m) => m.anilistSignIn(() => draw())) }, t('anilistSignInWith'))));
    if (e) out.push(h('button', { type: 'button', class: 'btn text small danger track-remove', onclick: () => { trackShut?.(); void (al.linked() ? removeEntry() : import('./libActions').then((m) => m.removeAnime(itemOf(a!)))); } }, icon('trash'), t(al.linked() ? 'animeRemoveEntry' : 'libRemoveFrom')));
    return out;
  };
  const trackSheet = (): void => {
    const sh = openSheet(t('tracking'), t('close'), { onClose: () => { trackAt = null; trackShut = null; } }); sh.el.classList.add('track-sheet', 'p12-solid');
    trackAt = h('div', { class: 'anime-track' }); trackShut = sh.close; sh.body.append(trackAt); trackAt.append(...trackLines(a!.episodes ?? Math.max(aired0, a!.entry?.progress ?? 0)));
  };
  /** A random episode — one not watched yet first, never a hidden one —: its page of the list, its row shown, and its
   *  sheet opened unless spoilers would show. */
  const randomPick = () => {
    if (!a) return; const hid = EL.hiddenOf(`al:${a.id}`); const prog0 = a.entry?.progress ?? 0;
    const pool = Array.from({ length: Math.max(0, aired0) }, (_, i) => i + 1).filter((n) => !hid.has(`1:${n}`)).map((n) => ({ season: 1, episode: n }) as TvEpisode);
    const v = randomEpisode(pool, (x) => x.episode <= prog0, () => true); if (!v) return;
    filter = 'all'; query = ''; search.input.value = ''; search.el.classList.remove('has'); range = Math.floor((v.episode - 1) / 100); draw();
    const row = body.querySelector<HTMLElement>(`.ep-row[data-ep="${v.episode}"]`); row?.scrollIntoView({ block: 'center' }); row?.focus();
    toast(t('randomPicked', { ep: localDigits(v.episode) }));
    if (row && !row.classList.contains('spoil')) row.click();
  };
  // (A save is never silent: «Saving…» when it takes a moment, then whether it was sent or kept to be sent.)
  // `shown`: the entry it was made from. When that is not AniList's own answer — the page's kept copy, or one replaced
  // since a sheet was opened —, AniList's is read first and only the change put on it (anilist.ts saveOverKept). Gives
  // the entry as it is now, undefined when it was not saved.
  const saveEntry = async (entry: AlEntry, shown: AlEntry | undefined): Promise<AlEntry | undefined> => { if (!a) return undefined;
    // (No account: kept in the app's library, sent when there is one.)
    if (!al.linked()) { L.edited({ ...titleOfAnime(a), status: entry.status, progress: entry.progress, score: entry.score, at: Date.now() }); return entry; }
    const slow = window.setTimeout(() => toast(t('animeSaving')), 400); try { const r = await (a.kept !== undefined || shown !== a.entry ? al.saveOverKept : al.saveOrQueue)(a.id, entry, shown ?? null); a.entry = r.entry; if (r.sent) a.kept = undefined; draw(); toast(r.sent ? t('animeSaved') : t('animeQueued')); return r.entry; } catch (e) { toast(`AniList: ${(e as Error).message}`, 'error'); return undefined; } finally { window.clearTimeout(slow); } };
  // (H18c) Progress lowered here lowers MyAnimeList's too (when it is ahead; anime/mal.ts malRewind).
  const malRewind = (to: number) => { const idMal = a?.idMal; if (idMal) void import('../anime/mal').then((m) => m.malRewind(idMal, to)).catch(() => undefined); };
  // (undo-redo) Unmarking episode n sets the progress to n − 1 — below the later episodes too. Shown at once, with the
  // progress it was in the Undo's line; sent to AniList only when the Undo is over (an Undo after sending would post a
  // second change, and its activity, where none was meant): Undo leaves AniList untouched and the entry exactly as it was.
  const unmark = (was: AlEntry, n: number) => {
    if (!a) return; const media = a; const next: AlEntry = { ...was, progress: n - 1 };
    const show = (x: AlEntry) => { media.entry = { ...x }; draw(); };
    show(next);
    void import('../ui/undo').then((u) => u.offerUndo(t('animeProgressSet', { to: localDigits(n - 1, 'prose'), from: localDigits(was.progress, 'prose') }), () => show(was), () => show(next), { commit: async () => { const x = await saveEntry(next, was); if (x?.progress === n - 1) malRewind(n - 1); } }));
  };
  const removeEntry = async () => { if (!a?.entry) return;
    // (Put in on this page, or known from the library only: the library's own way out.)
    if (!a.entry.id) { void import('./libActions').then((m) => m.removeAnime(itemOf(a!))); return; }
    if (!(await askYes(t('animeRemoveEntryConfirm'), t('animeRemoveEntry')))) return; try { await al.remove(a.entry.id, a.id); a.entry = undefined; draw(); toast(t('animeRemoved')); } catch (e) { toast(`AniList: ${(e as Error).message}`, 'error'); } };
  const scoreFmt = () => al.user()?.scoreFormat;
  const scoreOf10 = (): boolean => { const f = scoreFmt(); return !al.linked() || !f || al.scoreMax(f) === 10; };
  /** The show's score: ten stars, or the account's own scale where it is another one. A show not on the list goes on it with its score. */
  const scoreSheet = async () => {
    if (!a) return; const media = a; const e = a.entry; let v = e?.score ?? 0; const f = scoreFmt(); const stars = !al.linked() || !f || (al.scoreMax(f) === 10 && al.scoreStep(f) === 1);
    const { starSlider } = await import('./ratingsUi'); const sh = openSheet(t('rateTitle', { name: `⁨${titleOf(media)}⁩` }), t('close')); sh.el.classList.add('rate-sheet', 'score-sheet', 'p12-solid');
    const num = h('b', { class: 'rate-num' }); const save = h('button', { type: 'button', class: 'btn primary rate-save' }, icon('check'), t('save')) as HTMLButtonElement;
    const paint = () => { num.textContent = !v ? t('rateNone') : scoreOf10() ? t('rateOutOf', { n: localDigits(v) }) : localDigits(v); save.disabled = !v; };
    const put = (score: number) => { sh.close(); void saveEntry({ ...(e ?? { progress: media.format === 'MOVIE' ? 1 : 0, status: media.format === 'MOVIE' ? 'COMPLETED' : 'CURRENT', startedAt: al.today() }), score }, e); };
    const range = stars ? null : h('input', { type: 'range', min: '0', max: String(al.scoreMax(f!)), step: String(al.scoreStep(f!)), value: String(v), 'aria-label': t('animeScore'), oninput: () => { v = Number(range!.value); paint(); } }) as HTMLInputElement;
    save.onclick = () => put(v);
    sh.body.append(h('div', { class: 'rate-pick' }, range ?? starSlider(v, (n) => { v = n; paint(); }), num));
    sh.actions.append(...(e?.score ? [h('button', { type: 'button', class: 'btn text rate-remove', onclick: () => put(0) }, icon('trash'), t('rateRemove'))] : []), h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), save);
    paint();
  };
  const offInfo = INF.onInfo(id, setInfo); void INF.infoOf(id).then(setInfo).catch(() => undefined);
  /** The index's inputs gathered without holding the page: the downloads at once, the kept disk list at once (read
   *  again behind), the show's season (for numbers counted from the first season), then the known files checked. */
  const loadIndex = async (m: Anime) => {
    S = await import('../anime/epState'); if (gone) return;
    tasks = await getEngine().list().catch(() => [] as Task[]);
    const ref = S.showRefOf(m, al.titlesOf(m));
    diskList = S.diskFiles(m, ref, (f) => { if (gone) return; diskList = f; const was = ix; reindex(); if (changedStates(was, ix)) soon(); });
    reindex(); soon();
    const before = JSON.stringify(S.showRefOf(m, al.titlesOf(m)));
    void al.episodeArt(m.id).then((x) => S!.seasonInfo(m, x)).then(() => { if (gone || !S) return; if (JSON.stringify(S.showRefOf(m, al.titlesOf(m))) !== before) { reindex(); soon(); } }).catch(() => undefined);
    const paths = [...(ix?.eps.values() ?? [])].flatMap((x) => x.copies).filter((c) => c.state === 'done' && c.path).map((c) => c.path!);
    if (paths.length) void S.checkGone(paths).then((g) => { if (gone || !g.size) return; goneSet = g; reindex(); soon(); }).catch(() => undefined);
  };
  // (Its sequel's page fetched ahead when idle: going on to the next season opens at once.)
  let sequelWarm = false;
  const warmSequel = (m: Anime): void => {
    if (sequelWarm) return; sequelWarm = true;
    const sq = m.relations?.find((r) => r.relation === 'SEQUEL' && !['MANGA', 'NOVEL', 'ONE_SHOT'].includes(r.format ?? ''));
    if (sq) idleWarm(root, [() => al.halfFree() && al.warmMedia(sq.id, ctl.signal)], ctl.signal);
  };
  // (Asked for once with the page; what hangs on the show's names and numbers — its files, its filler episodes — again
  // when a later answer changed them. The other seasons: once, from an answer that has them.)
  let begun = false; let builtFor = ''; let seasons = false;
  const begin = (m: Anime): void => {
    moreShots(); void INF.infoOf(id, INF.hintOf(m)).then(setInfo).catch(() => undefined);
    if (!begun) {
      begun = true;
      void import('./awardsUi').then((W) => { AWU = W; if (a && W.winsFor(a).length) soon(); }).catch(() => undefined);
      void Promise.all([import('./animeNotes'), import('../anime/notes').then((N) => N.notesOf(id))]).then(([v, x]) => { NV = v; notes = x; if (gone) return; soon(() => { focusEp(); const ask = pending('kt.anime.reviewAsk'); if (ask && Date.now() - (ask.at ?? 0) < 10 * 60e3) askReview(ask.ep); }); }).catch(() => undefined);
      void import('../anime/stream').then((st) => st.streamProviders()).then((x) => { streams = x.length; if (streams) soon(); }).catch(() => undefined);
      void import('./animeMore').then((x) => { if (gone) return; MORE = x.animeMore(m, ctl.signal, () => { if (!gone) place?.(); }); place?.(); }).catch(() => undefined);
    } else MORE?.update();
    if (!m.mirror && !seasons) { seasons = true; void import('./animeFranchise').then((F) => F.franchiseOf(m, ctl.signal).then((chain) => { if (chain.length > 1 && !gone) { fr = chain; soon(); } })).catch(() => undefined); }
    const now = JSON.stringify([al.titlesOf(m), m.episodes, m.format, m.status, m.seasonYear, m.idMal]); if (now === builtFor) return; builtFor = now;
    void loadIndex(m); void fillersOf(m).then((x) => { fillers = x; if (x.size) soon(); }).catch(() => undefined);
    warmSequel(m);
  };
  // (The show asked for with a time budget. Opened before: as it was, at once, and AniList's answer put in its place when
  // it comes. A slow or failed answer is said, with «Try again», in place of the page or above it. The library is told
  // what AniList says only by its answer, never by a kept page: that would set a title back.)
  netLoad<Anime>({ host: net, signal: ctl.signal, live: () => !gone, key: `show:${id}`, empty: () => true, look: { wait: titleWait, kept: t('animeNetKeptPage') },
    ask: (n, part) => al.media(id, { ...n, whole: true, part } as al.HybridNet), show: (m, box) => { if (gone) return; box.replaceChildren(); a = m; fromLib(!m.kept); draw(); begin(m); } });
  // Downloads of this show followed as they go: each episode's bar and percentage moved in place; the page
  // redrawn when one is added, finishes or fails.
  // Downloads of this show followed as they go: each episode's own bar and words moved in place; the page redrawn
  // when an episode's state changes (added, its file complete, failed, paused).
  const offTasks = getEngine().onChange((ts) => {
    if (!a || gone || !S) return; tasks = ts; const was = ix; reindex();
    if (changedStates(was, ix)) { soon(); return; }
    for (const x of ix?.eps.values() ?? []) {
      if (x.state !== 'downloading' && x.state !== 'paused') continue;
      const row = body.querySelector<HTMLElement>(`.ep-row[data-ep="${x.ep}"]`); if (!row) continue;
      const bar = row.querySelector<HTMLElement>('.ep-prog i'); if (bar) bar.style.width = `${Math.max(2, x.pct ?? 0)}%`;
      const chip = row.querySelector('.ep-chip'); if (chip) chip.replaceWith(stateChip(x, pcNow())!);
      row.querySelector<EpDlButton>('.ep-dl')?.update(epDl(x));
    }
    if (a.format === 'MOVIE') headEl?.querySelector<EpDlButton>('.tv-actions .ep-dl')?.update(epDl(ix?.eps.get(1)));
  });
  const onWide = () => draw(); TH.wide.addEventListener('change', onWide);
  const tick = tickCountdowns(body);
  loadProg();
  root.dispose = () => { gone = true; offInfo(); TH.wide.removeEventListener('change', onWide); auto.dispose(); ctl.abort(); window.clearInterval(tick); offTasks(); window.removeEventListener('kt-anime-watched', onWatched); window.removeEventListener('kt-anime-library', onLib); window.removeEventListener('keydown', onSelKey); unSelBack?.(); dropBar?.(); };
  return root;
}
/** A yes/no in the app's own sheet (a browser confirm() looks foreign and blocks). */
function askYes(text: string, yes: string): Promise<boolean> {
  return new Promise((res) => { const sh = openSheet(text, t('close')); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { sh.close(); res(false); } }, t('cancel')), h('button', { type: 'button', class: 'btn primary danger', onclick: () => { sh.close(); res(true); } }, yes)); });
}
const GRID_KEY = 'kt.anime.epGrid';
/** What stands beside the episodes in a wide window. */
const SIDE = new Set(['syn', 'track', 'trk', 'awards', 'about']);
/** Whether any episode's state (or its count of copies) differs between two indexes — a redraw then, else bars moved in place. */
function changedStates(x: ShowIndex | null, y: ShowIndex | null): boolean {
  if (!x || !y) return x !== y; if (x.eps.size !== y.eps.size || x.extras.length !== y.extras.length) return true;
  for (const [n, e] of y.eps) { const o = x.eps.get(n); if (!o || o.state !== e.state || o.have !== e.have || o.inBatch !== e.inBatch || o.best?.taskId !== e.best?.taskId) return true; }
  return false;
}
const relName = (r: string): string => ({ PREQUEL: t('relPrequel'), SEQUEL: t('relSequel'), SIDE_STORY: t('relSide'), PARENT: t('relParent'), ALTERNATIVE: t('relAlternative'), SPIN_OFF: t('relSpinoff'), SOURCE: t('relSource'), ADAPTATION: t('relAdaptation') } as Record<string, string>)[r] ?? r;

/** The torrents of an episode (0: a batch or a movie): every provider asked at once, results ranked, one tap
 *  to download (in order, so it can play as it comes) with the show and episode remembered for tracking. */
/** A show's releases from every source, to pick one: to download (`mode` «download»), or to watch now (`stream`:
 *  played while it comes, and remembered — a batch goes on with the next episodes). */
export async function torrentSheet(a: Anime, episode: number, mode: 'download' | 'stream' = 'download'): Promise<void> {
  // (A film, or a show of one episode: its releases carry no number, and watching one is watching episode 1.)
  const single = a.format === 'MOVIE' || a.episodes === 1; const whole = !episode && !single;
  const sh = openSheet(episode ? `${titleOf(a)} · ${t('episodeN', { n: episode })}` : titleOf(a), t('close'));
  // (The add-ons brought up to date behind what is there: a slow catalogue does not hold the search.)
  const busy = h('div', { class: 'stream-skel', 'aria-hidden': 'true' }); sh.body.append(busy);
  await Promise.race([syncBuiltins().catch(() => undefined), new Promise<void>((ok) => setTimeout(ok, 1500))]);
  const ps = (await providers()).filter((p) => p.enabled && p.role !== 'stream' && servesStreams(p)); busy.remove();
  if (!ps.length) { sh.body.append(h('div', { class: 'empty small' }, h('p', null, t('animeNoProviders')), h('button', { type: 'button', class: 'btn primary small', onclick: () => { sh.close(); navigate('/settings/anime'); } }, icon('puzzle'), t('animeProviders')))); return; }
  // (The releases source by source, as the stream list shows them — src/views/streamList.ts —: a group per source in
  // the sources' order, each ranked as the show's choices say; the best of them all first, on its own. A source's chip
  // shows that source alone.)
  const status = h('div', { class: 'chips provider-chips' });
  const states = new Map<string, { state: 'loading' | 'done' | 'failed'; error?: string; site?: string; items: TorrentResult[] }>(); let onlySrc = ''; const provs: ProviderEntry[] = [...ps];
  const resetChips = () => { onlySrc = ''; for (const p of ps) states.set(p.id, { state: 'loading', items: [] }); status.replaceChildren(...ps.map((p) => h('span', { class: 'chip small busy', dataset: { id: p.id } }, h('span', { class: 'spinner tiny' }), p.name))); };
  const list = h('div', { class: 'torrent-list stream-list' });
  const [{ streamGroup, batchGroup, sourceLine, releaseLine }, { bdChip, bdEmpty }] = await Promise.all([import('./streamList'), import('./bdChip')]);
  const [{ isBatch }, { seasonFits }, { showRefOf }] = await Promise.all([import('../streams/batch'), import('../anime/anitomy'), import('../anime/epState')]); const season = showRefOf(a, []).season, titles = al.titlesOf(a);
  const BD = await import('../streams/bluray'); let bd = BD.bdOnly('anime');
  const want = getSettings().animeQuality;
  const filterOn = h('label', { class: 'switch-row small' }, h('span', { class: 'grow' }, t('animeOnlyMatching')), h('input', { type: 'checkbox', checked: true, onchange: () => redraw() }));
  let qual = ''; let sort: 'rank' | 'seeds' | 'size' = 'rank';
  const tools = h('div', { class: 'chip-row wrap search-tools' });
  // (The «Blu-ray» chip first — one tap to the disc releases —, its count kept up by redraw.)
  const bdBox = h('span', { class: 'bd-box' });
  const drawTools = () => tools.replaceChildren(bdBox, ...['', '2160', '1080', '720', '480'].map((q) => h('button', { type: 'button', class: 'chip small' + (qual === q ? ' on' : ''), onclick: () => { qual = q; drawTools(); redraw(); } }, q ? `${q}p` : t('allQualities'))), h('span', { class: 'chip-sep' }),
    h('button', { type: 'button', class: 'chip small', onclick: () => { sort = sort === 'rank' ? 'seeds' : sort === 'seeds' ? 'size' : 'rank'; drawTools(); redraw(); } }, icon('sort'), t(sort === 'rank' ? 'sortBest' : sort === 'seeds' ? 'sortSeeds' : 'sortSize')));
  drawTools();
  // (The name the sources are asked for, changeable: when the show's own titles find nothing, any name typed.)
  const nameIn = h('input', { type: 'search', class: 'search-input', dir: 'auto', enterkeyhint: 'search', placeholder: t('searchByName') }) as HTMLInputElement;
  const altTitles = h('div', { class: 'chip-row wrap alt-titles' });
  const nameForm = h('form', { class: 'search-form torrent-name', onsubmit: (e: Event) => { e.preventDefault(); void run(nameIn.value.trim()); } }, nameIn, h('button', { type: 'submit', class: 'btn tonal small', 'aria-label': t('search') }, icon('search'), h('span', { class: 'btn-label' }, t('search'))));
  // (One line over the releases — what a tap does, the search by another name, the choices —, so that the first of them
  // are in sight; the rest unfolds under it.)
  const autoNext = h('label', { class: 'switch-row small' }, h('span', { class: 'grow' }, t('watchAutoNext')), h('input', { type: 'checkbox', checked: !!getSettings().animeWatchAuto, onchange: (e: Event) => updateSettings({ animeWatchAuto: (e.target as HTMLInputElement).checked }) }));
  const seg = h('div', { class: 'segmented src-mode', role: 'group', 'aria-label': t('epChoose') });
  const drawMode = () => { autoNext.hidden = mode !== 'stream'; seg.replaceChildren(...([['stream', 'play', t('tvWatch')], ['download', 'download', t('epDlStart')]] as const).map(([m, ic, l]) => h('button', { type: 'button', 'aria-pressed': String(mode === m), dataset: { mode: m }, onclick: () => { if (mode === m) return; mode = m; drawMode(); void askPacks(); redraw(); } }, icon(ic), l))); };
  // (A whole season is downloaded: no one episode of it to watch from here.)
  const line = sourceLine(h('div', { class: 'grow' }, whole ? h('b', null, t('epChoose')) : seg), h('div', { class: 'src-panel src-name' }, nameForm, altTitles), h('div', { class: 'src-panel src-filters' }, status, tools, ...(episode && !single ? [filterOn] : []), ...(episode ? [autoNext] : [])));
  sh.body.append(...line.els, list);
  let all: TorrentResult[] = [];
  const row = (r: TorrentResult) => {
    const p = parseFilename(r.title); const group = p.group ?? r.group, tag = favTag('anime', groupsOfRelease(r)); // (Said below only where neither the first tag nor the name above has it.)
    const bits = [r.resolution ?? p.resolution ?? '', r.size ? formatBytes(r.size) : '', `\u2066↑${localDigits(r.seeders)}\u2069`, r.type === 'best' ? t('animeBest') : r.type === 'batch' || p.batch ? t('animeBatch') : '', group && !tag && !r.title.includes(group) ? group : '', r.provider].filter(Boolean).join(' · ');
    const tags = releaseTags(r, t('relBestTag'), { best: t('relPick'), alt: t('relPickAlt') }).filter((x) => x.id !== 'res' && x.id !== 'match');
    const main = h('button', { type: 'button', class: `result-row acc-${r.accuracy}` + (r.type === 'best' ? ' best' : ''), onclick: () => void add(r) }, icon(mode === 'stream' ? 'play' : r.url ? 'link' : 'magnet'), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, r.title), tag || tags.length ? h('span', { class: 'rel-tags', dir: 'ltr' }, tag, ...tags.map((x) => h('span', { class: 'rel-tag' + (x.good ? ' good' : '') + ` t-${x.id}` }, x.label))) : null, releaseLine(bits)));
    const star = favStar('anime', groupsOfRelease(r)), files = !r.url && canPick(); if (!files && !star) return main;
    return h('div', { class: 'result-wrap' }, main, withStar(star, !files ? null : h('button', { type: 'button', class: 'icon-btn result-files', title: t('pickFilesTitle'), 'aria-label': t('pickFilesTitle'), onclick: () => void add(r, true) }, icon('list'))));
  };
  /** The batches holding the episode to watch, first in the list: what the sources gave for the episode, and what they
   *  give when asked for the whole show (`packs` — an episode's search alone brings few). */
  const packs = new Map<string, TorrentResult[]>(); let allPacks = false; let abs: number | undefined;
  const holdsIt = (r: TorrentResult): boolean => {
    if (!isBatch(r)) return false; const p = parseFilename(r.title);
    if (p.episodeEnd !== undefined && p.episode !== undefined) return [episode, abs].some((n) => n !== undefined && n >= p.episode! && n <= p.episodeEnd!);
    return r.accuracy === 'high' || seasonFits(p, season);
  };
  const canPick = () => !!getEngine().torrentInfo && getEngine().can.pickFiles && !(getSettings().debridDefault && getSettings().addons.includes('debrid'));
  let none: HTMLElement | null = null; // (nothing found anywhere: what else to try, kept when Watch or Download is switched)
  const redraw = () => {
    line.on(!!qual || !!onlySrc || bd || sort !== 'rank');
    const only = episode && !single && (filterOn.querySelector('input') as HTMLInputElement).checked;
    const quality = (r: TorrentResult) => !qual || (r.resolution ?? parseFilename(r.title).resolution ?? '').startsWith(qual);
    const keepBut = (r: TorrentResult) => (!only || r.accuracy === 'high' || matchesEpisode(parseFilename(r.title), episode)) && quality(r);
    const keep = (r: TorrentResult) => keepBut(r) && (!bd || BD.isBluRay(r.title));
    // (By seeders or size: «Blu-ray first» kept over that order too.)
    const bdFirst = (x: TorrentResult[]) => (bluRayFirstOn() ? BD.bluRayFirst(x, (r) => r.title) : x);
    // (`any`: the batches' own group, chosen already: only the quality and Blu-ray choices apply.)
    // (Another season's episode of this number — «2nd Season - 05» for the first season's fifth — after those of this one.)
    const ours = (x: TorrentResult[]) => { const fit = new Set(x.filter((r) => r.accuracy === 'high' || seasonFits(parseFilename(r.title), season))); return fit.size === x.length ? x : [...x.filter((r) => fit.has(r)), ...x.filter((r) => !fit.has(r))]; };
    const order = (rs: TorrentResult[], any = false) => { const x = ours(rank(rs.filter(any ? (r) => quality(r) && (!bd || BD.isBluRay(r.title)) : keep), want, undefined, { one: !!episode && !any, titles })); return sort === 'seeds' ? bdFirst([...x].sort((p, q) => q.seeders - p.seeders)) : sort === 'size' ? bdFirst([...x].sort((p, q) => q.size - p.size)) : x; };
    status.querySelectorAll<HTMLElement>('.chip[data-id]').forEach((c) => c.classList.toggle('on', c.dataset.id === onlySrc));
    const shownPs = provs.filter((p) => !onlySrc || p.id === onlySrc);
    // (Counted, and «none» said, over the sources shown: one source picked with no Blu-ray says so too.)
    const pool = shownPs.flatMap((p) => states.get(p.id)?.items ?? []); const bdN = pool.filter((r) => keepBut(r) && BD.isBluRay(r.title)).length;
    bdBox.replaceChildren(...(all.length ? [bdChip(bd, bdN, () => { bd = !bd; BD.setBdOnly('anime', bd); redraw(); })] : []));
    const best = ours(rank(shownPs.flatMap((p) => states.get(p.id)?.items ?? []).filter(keep), want, undefined, { one: !!episode, titles }))[0];
    const groups = shownPs.map((p) => { const st = states.get(p.id) ?? { state: 'loading' as const, items: [] }; const rs = order(st.items); return streamGroup({ id: p.id, name: p.name, state: st.state, error: st.error, site: st.site, onSite: () => void run(nameIn.value.trim(), true), count: rs.length, rows: rs.slice(0, 60).map(row) }); });
    const had = new Set<string>(); const top = mode === 'stream' && episode ? order(shownPs.flatMap((p) => [...(states.get(p.id)?.items ?? []), ...(packs.get(p.id) ?? [])]).filter((r) => { const k = r.hash || r.url || r.link; return holdsIt(r) && !had.has(k) && !!had.add(k); }), true) : [];
    list.replaceChildren(...(top.length ? [batchGroup(top.map(row), allPacks, () => { allPacks = true; redraw(); })] : []), ...(best ? [streamGroup({ id: 'best', name: t('animeBest'), state: 'done', count: 1, rows: [row(best)], cls: 'stream-best' })] : []), ...groups);
    // (Only Blu-ray and none: said so, with every release back, or the sources asked again with «BD» added.)
    const term = nameIn.value.trim();
    if (bd && !bdN && pool.some(keepBut) && !status.querySelector('.busy')) list.prepend(bdEmpty(() => { bd = false; BD.setBdOnly('anime', false); redraw(); }, !term || /\bBD$/i.test(term) ? undefined : () => { nameIn.value = `${term} BD`; void run(nameIn.value); }));
    else if (!all.some(keep) && !top.length && !status.querySelector('.busy')) list.append(none ?? h('p', { class: 'empty small' }, t('noResults')));
  };
  /** One release added: a batch (or any torrent, when asked) shows its files first — this episode's ticked. */
  const add = async (r: TorrentResult, choose = false) => {
    try {
      const source = r.url ? { url: r.url, ...(r.headers ? { headers: r.headers } : {}) } : { magnet: magnetOf(r) }; const meta = { anilistId: a.id, title: titleOf(a), episode: episode || undefined, batch: !episode || undefined, cover: a.cover, provider: r.provider, hash: r.hash, fileIdx: r.fileIdx };
      if (mode !== 'stream' && !r.url && getSettings().debridDefault && getSettings().addons.includes('debrid')) {
        // (One episode cached on a service: only its file, as one direct download — src/downloads/viaDebrid.ts —, not
        // the whole torrent fetched to the cloud first; Harbor's pick → debrid → download.)
        if (episode && r.hash && !choose) {
          const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta as Task['meta'])).catch(() => undefined);
          const via = await import('../downloads/viaDebrid').then((D) => D.addViaDebrid({ infoHash: r.hash, fileIdx: r.fileIdx }, { hint: { season: null, episode }, meta: meta as Task['meta'], ...(dir ? { dir } : {}) })).catch(() => null);
          if (via) { toast(t('dlViaDebrid', { service: (await import('../debrid')).DEBRID_NAMES[via.meta?.debrid as 'torbox'] ?? via.meta?.debrid ?? '' }), 'info', 4000); if (isBatch(r)) void import('../anime/watch').then((w) => w.rememberPick(a.id, r, episode || undefined)); void import('../ui/dlFloat').then((m) => m.downloadStarted(via, r.title)); sh.close(); return; }
        }
        const { sendToDebrid } = await import('../debrid/transfers'); const d = await sendToDebrid(source, { meta }); toast(d.kind === 'cloud' ? t('debridSent', { name: d.name }) : t('taskAdded', { name: d.name }), 'info', 5000, { label: t('toastShow'), run: () => navigate('/') }); sh.close(); return; }
      if (mode === 'stream') {
        // (Watched now: the file chosen first when asked; played while it comes; the release remembered.)
        let pick = r;
        if (choose && !r.url && canPick()) { const { pickFiles } = await import('./pickFiles'); const got = await pickFiles(source, r.title, episode ? [episode] : []); if (got === null) return; if (got !== 'all' && got.length) pick = { ...r, fileIdx: got[0] }; }
        sh.close(); const w = await import('../anime/watch'); w.rememberPick(a.id, r, episode || (single ? 1 : undefined)); await w.watchEpisode(a, episode || (single ? 1 : 0), `${titleOf(a)}${episode ? ` · ${t('episodeN', { n: episode })}` : ''}`, pick, () => void torrentSheet(a, episode, 'stream')); return;
      }
      let files: number[] | undefined = !r.url && r.fileIdx !== undefined && episode ? [r.fileIdx] : undefined;
      if (!r.url && canPick()) {
        const { pickFiles } = await import('./pickFiles');
        // (AN3) A batch: what is already here or coming left unticked — the batch button and the episode's button feed one index.
        const S = await import('../anime/epState'); const have = episode ? undefined : await S.haveEpisodes(a).catch(() => undefined);
        const got = await pickFiles(source, r.title, episode ? [episode] : [], undefined, { have, show: S.showRefOf(a, al.titlesOf(a)) }); if (got === null) return;
        files = got === 'all' ? undefined : got;
      }
      { const S = await import('../anime/epState'); const fe = await S.fileEpsForAdd(source, a).catch(() => undefined); if (fe) (meta as Task['meta'] & object).fileEps = fe; }
      { const L = await import('../downloads/layoutRuntime'); const pp = await L.placePathsFor(source, a).catch(() => undefined); if (pp) (meta as Task['meta'] & object).placePaths = pp; }
      // (AN3-E) The show's own folder under the layout, when one is set (the root checked first).
      const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta as Task['meta']));
      const tk = await getEngine().add({ source, name: r.url ? r.title : undefined, sequential: !!r.url, files, meta, ...(dir ? { dir } : {}) });
      // (One episode only downloaded is not a source gone on in: the batch being watched stays the one in use.)
      if (isBatch(r)) void import('../anime/watch').then((w) => w.rememberPick(a.id, r, episode || undefined));
      // (Downloaded in the background: the show's page stays; «Show» goes to the download.)
      void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, r.title)); sh.close();
    } catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); }
  };
  // (The show's names are known at once; its ids elsewhere come while every source shows it is being asked.)
  // (Which of them are recommended for the show — by their hash — is asked beside the search, and never waited for.)
  let picks: Record<string, 'best' | 'alt'> | null = null; void import('../anime/info/index').then((I) => I.picksOf(a.id, INF.hintOf(a))).then((x) => { picks = x; if (markPicks([...all, ...[...packs.values()].flat()], picks) && sh.el.isConnected) redraw(); }).catch(() => undefined);
  const baseP = buildQuery(a, episode); const names = al.titlesOf(a); let token = 0; let askPacks: () => Promise<unknown> | null = () => null;
  nameIn.value = names[0] ?? '';
  altTitles.replaceChildren(...names.slice(0, 6).map((n) => h('button', { type: 'button', class: 'chip small', dir: 'auto', onclick: () => { nameIn.value = n; void run(n); } }, n)));
  async function run(name: string, fresh = false): Promise<void> {
    const my = ++token; all = []; none = null; packs.clear(); resetChips(); redraw();
    const base = await baseP; if (my !== token) return; abs = base.absoluteEpisodeNumber;
    // (The show's own titles at first; a name typed by hand replaces them, and the sources search by it.)
    const q = name && name !== base.titles[0] ? { ...base, titles: [name, ...base.titles.filter((x) => x !== name)], query: name } : base;
    // (To watch one episode: the sources asked for the show's batches too; a source that fails there has said so already.)
    let asked: Promise<unknown> | null = null;
    askPacks = () => (asked ??= mode === 'stream' && episode && !single ? searchAll({ ...q, episode: 0, absoluteEpisodeNumber: undefined }, (p: ProviderEntry, res) => {
      if (my !== token || res instanceof Error) return; const got = res.filter(isBatch); markPicks(got, picks); if (got.length) { packs.set(p.id, got); redraw(); }
    }).catch(() => undefined) : null);
    const forPacks = askPacks();
    await searchAll(q, (p: ProviderEntry, res) => {
      if (my !== token) return;
      const chip = status.querySelector<HTMLElement>(`[data-id="${CSS.escape(p.id)}"]`);
      if (chip) { chip.classList.remove('busy'); chip.querySelector('.spinner')?.remove(); if (res instanceof Error) { chip.classList.add('failed'); chip.title = res.message; chip.prepend(icon('alert')); chip.onclick = () => toast(`${p.name}: ${res.message}`, 'error', 6000); } else { chip.append(h('small', null, ` ${countResults(res.length)}`)); chip.setAttribute('role', 'button'); chip.tabIndex = 0; chip.onclick = () => { onlySrc = onlySrc === p.id ? '' : p.id; redraw(); }; } }
      if (!provs.some((x) => x.id === p.id)) provs.push(p);
      states.set(p.id, res instanceof Error ? { state: 'failed', error: res.message, site: (res as Error & { site?: string }).site, items: [] } : { state: 'done', items: res });
      if (!(res instanceof Error)) { markPicks(res, picks); all = all.concat(res); redraw(); }
      else redraw();
    }, { fresh });
    if (!all.length) await forPacks;
    if (my === token && !all.length && ![...packs.values()].flat().some(holdsIt)) list.replaceChildren(none = h('div', { class: 'empty small' }, h('p', null, t('noResultsTryName')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { line.openName(); nameIn.focus(); nameIn.select(); } }, icon('pen'), t('searchByName')), h('button', { type: 'button', class: 'btn text small', onclick: () => { sh.close(); navigate(`/search?q=${encodeURIComponent(`${nameIn.value.trim() || titleOf(a)}${episode ? ` ${String(episode).padStart(2, '0')}` : ''}`)}`); } }, icon('magnet'), t('searchEverywhere'))));
  }
  drawMode(); await run('');
}

/** Episodes from–to in one go, with the show's choices (a batch download); optionally kept as a rule. */
function choiceFields(c: Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'>): HTMLElement[] {
  const res = h('div', { class: 'chip-row wrap' }); const drawRes = () => res.replaceChildren(...['', '2160', '1080', '720', '480'].map((q) => h('button', { type: 'button', class: 'chip small' + (c.resolution === q ? ' on' : ''), onclick: () => { c.resolution = q; drawRes(); } }, q ? `${q}p` : t('allQualities')))); drawRes();
  const dub = h('div', { class: 'chip-row wrap' }); const drawDub = () => dub.replaceChildren(...([['any', t('audioAny')], ['sub', t('audioSub')], ['dub', t('audioDub')]] as const).map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (c.dub === k ? ' on' : ''), onclick: () => { c.dub = k; drawDub(); } }, l))); drawDub();
  const text = (label: string, k: 'group' | 'require' | 'avoid', ph: string) => h('label', { class: 'field' }, h('span', null, label), h('input', { type: 'text', dir: 'ltr', value: c[k], placeholder: ph, oninput: (e: Event) => { c[k] = (e.target as HTMLInputElement).value; } }));
  return [h('span', { class: 'label' }, t('animeQuality')), res, h('span', { class: 'label' }, t('audioPref')), dub, text(t('releaseGroup'), 'group', 'SubsPlease'), text(t('mustHave'), 'require', 'HEVC, 10bit'), text(t('mustNotHave'), 'avoid', 'CR, AAC')];
}
function rangeSheet(a: Anime, from: number, to: number, onlyMissing = false, now = false): void {
  const sh = openSheet(`${titleOf(a)} · ${t('autoRange')}`, t('close'));
  const r0 = ruleOf(a.id); const c = { resolution: r0?.resolution ?? getSettings().animeQuality, group: r0?.group ?? '', dub: r0?.dub ?? 'any', require: r0?.require ?? '', avoid: r0?.avoid ?? '' } as Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'>;
  const num = (label: string, v: number, set: (n: number) => void) => h('label', { class: 'num-field' }, h('span', null, label), h('input', { type: 'number', min: '1', value: String(v), inputmode: 'numeric', onchange: (e: Event) => set(Math.max(1, Number((e.target as HTMLInputElement).value) || 1)) }));
  let skipFillers = false, skipHave = true, preferBatch = a.status === 'FINISHED', keep = false, review = getSettings().animeReview ?? true;
  const sw = (label: string, on: boolean, set: (v: boolean) => void) => h('label', { class: 'row switch-row' }, h('span', null, label), h('input', { type: 'checkbox', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
  sh.body.append(h('div', { class: 'num-row' }, num(t('fromEpisode'), from, (n) => { from = n; }), num(t('toEpisode'), to, (n) => { to = n; })), ...choiceFields(c),
    // («Download the missing ones»: what is here or coming is always skipped — no switch to turn that off.)
    sw(t('skipFillers'), skipFillers, (v) => { skipFillers = v; }), ...(onlyMissing ? [] : [sw(t('skipDownloaded'), skipHave, (v) => { skipHave = v; })]), sw(t('preferBatch'), preferBatch, (v) => { preferBatch = v; }),
    ...(a.status === 'RELEASING' ? [sw(t('autoKeep'), keep, (v) => { keep = v; })] : []), sw(t('reviewPicks'), review, (v) => { review = v; updateSettings({ animeReview: v }); }));
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('autoRangeStart')) as HTMLButtonElement;
  sh.actions.append(go);
  go.addEventListener('click', async () => {
    if (to < from) [from, to] = [to, from];
    const log = h('div', { class: 'range-log' }); let stopped = false;
    sh.body.replaceChildren(h('p', { class: 'src' }, `${t('episodeN', { n: from })} – ${t('episodeN', { n: to })}`), log);
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { stopped = true; } }, t('stop')));
    if (keep) { saveRule({ anilistId: a.id, title: titleOf(a), cover: a.cover, ...c, next: to + 1, enabled: true }); startAuto(); }
    if (review && !(preferBatch && to - from >= 3)) { await reviewRange(sh, log, a, { from, to, choices: c, skipFillers, skipHave, preferBatch }, () => stopped); return; }
    const n = await downloadRange(a, { from, to, choices: c, skipFillers, skipHave, preferBatch }, (ep, state, title) => {
      log.prepend(h('div', { class: 'range-row s-' + state }, h('b', null, localDigits(ep)), h('span', { class: 'grow', dir: 'auto' }, state === 'added' || state === 'batch' ? title ?? '' : t(state === 'have' ? 'downloaded' : state === 'filler' ? 'filler' : 'autoNone'))));
    }, () => stopped);
    toast(t('autoRangeDone', { n: countEpisodes(n) })); sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); } }, t('done')));
  });
  // (Which episodes was asked before: views/stagesAddEpisodes.ts.)
  if (now) go.click();
}
const defaultRule = (a: Anime, next: number): AutoRule => ({ anilistId: a.id, title: titleOf(a), cover: a.cover, resolution: getSettings().animeQuality, group: '', dub: 'any', require: '', avoid: '', next, enabled: true } as AutoRule);
/** The auto downloader for one show: new episodes fetched as they air, with these choices. */
function ruleSheet(a: Anime, next: number, changed: () => void): void {
  const sh = openSheet(`${titleOf(a)} · ${t('autoTitle')}`, t('close'));
  const r = ruleOf(a.id) ?? defaultRule(a, next);
  const c = { ...r };
  const from = h('input', { type: 'number', min: '1', value: String(r.next), inputmode: 'numeric', onchange: (e: Event) => { c.next = Math.max(1, Number((e.target as HTMLInputElement).value) || 1); } });
  const numF = (label: string, k: 'minSeeders' | 'maxSizeMb' | 'delayHours', hint?: string) => h('label', { class: 'num-field' }, h('span', null, label, hint ? h('small', { class: 'src' }, ` ${hint}`) : null), h('input', { type: 'number', min: '0', value: String(c[k] ?? ''), placeholder: '0', inputmode: 'numeric', onchange: (e: Event) => { const v = Number((e.target as HTMLInputElement).value); c[k] = v > 0 ? v : undefined; } }));
  const provIn = h('input', { type: 'text', dir: 'ltr', value: c.providers ?? '', placeholder: 'site-a, site-b', onchange: (e: Event) => { c.providers = (e.target as HTMLInputElement).value.trim() || undefined; } });
  sh.body.append(h('p', { class: 'hint' }, t('autoHint')), h('label', { class: 'num-field' }, h('span', null, t('fromEpisode')), from), ...choiceFields(c),
    // (Torrents too, or only what a debrid service holds — views/autoManager.ts has the same choice.)
    h('div', { class: 'row auto-source' }, h('span', { class: 'grow' }, t('autoSourceLabel')), pickButton(t('autoSourceLabel'), [['p2p', t('autoAllowP2p')], ['cached', t('autoCachedOnly')]], c.allowP2p === false ? 'cached' : 'p2p', (v) => { c.allowP2p = v === 'p2p' ? undefined : false; if (v === 'cached') void import('./autoManager').then((M) => M.cachedKeyHint()); }, t('close'))),
    h('details', { class: 'auto-more' }, h('summary', null, t('autoMoreRules')), numF(t('autoMinSeeders'), 'minSeeders'), numF(t('autoMaxSize'), 'maxSizeMb', 'MB'), numF(t('autoDelay'), 'delayHours', t('hoursUnit')), h('label', { class: 'field' }, h('span', { class: 'label' }, t('autoProviders'), h('small', { class: 'src' }, ` ${t('autoProvidersHint')}`)), provIn)));
  sh.actions.append(...(ruleOf(a.id) ? [h('button', { type: 'button', class: 'btn tonal', onclick: () => { dropRule(a.id); toast(t('autoOff')); sh.close(); changed(); } }, icon('trash'), t('autoStop'))] : []),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => { saveRule({ ...c, enabled: true }); startAuto(); sh.close(); changed(); toast(t('autoOn')); await checkRules(false); } }, icon('bell'), t('autoSave')));
}

/** One episode, tapped: watch it now (the best release, played while it comes), online through a streaming
 *  extension, download it (the best release, or one chosen from the list), play what is downloaded, mark it seen. */
function episodeSheet(a: Anime, n: number, title: string, thumb: string | undefined, changed: () => void, noted = false, note?: () => void, about?: () => HTMLElement | null): void {
  const sh = openSheet(`${titleOf(a)} · ${t('episodeN', { n })}`, t('close')); sh.el.classList.add('ep-sheet');
  sh.body.append(h('div', { class: 'ep-sheet-head' }, thumb ? h('img', { src: thumb, alt: '' }) : h('span', { class: 'ep-num big' }, localDigits(n, 'prose')), h('b', { dir: 'auto' }, title)), about?.() ?? '');
  // (What opens and closes it stands last, under every row: coming late, it moves nothing.)
  const foot = h('div', null); sh.body.append(foot); if (INF.infoOn('themes')) void import('./animeThemes').then((T) => { if (sh.el.isConnected) foot.append(T.themesHere(a, n)); }).catch(() => undefined);
  const row = (ic: string, label: string, hint: string, fn: () => void, primary = false) => foot.before(h('button', { type: 'button', class: 'dest-row' + (primary ? ' primary' : ''), onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, h('span', null, label), hint ? h('small', { class: 'src' }, hint) : null)));
  const show = titleOf(a);
  // (The sheet put back when the player is left.)
  const back = () => episodeSheet(a, n, title, thumb, changed, noted, note, about);
  void (async () => {
    const got = await import('../anime/watch').then((m) => m.taskFor(a.id, n));
    if (got) {
      const pct = got.total > 0 ? Math.round((got.done / got.total) * 100) : 0;
      foot.before(h('div', { class: 'ep-sheet-prog' }, h('div', { class: 'task-bar' }, h('i', { style: { width: `${got.state === 'done' ? 100 : pct}%` } })), h('small', { class: 'src' }, got.state === 'done' ? t('downloaded') : t('downloading', { p: localDigits(pct) }))));
      row('play', got.state === 'done' ? t('play') : t('stream'), got.state === 'done' ? (got.meta as { episode?: number } | undefined)?.episode === n ? '' : t('epWatchContinue', { name: got.name }) : t('epStreamHint'), () => void import('../anime/watch').then((m) => m.watchEpisode(a, n, `${show} · ${t('episodeN', { n })}`, undefined, back)), true);
      row('info', t('details'), '', () => navigate(`/task/${encodeURIComponent(got.id)}`));
    } else {
      // (Watch now says what it will play: the batch picked before, gone on in — or the best release found.)
      const same = sameBatch(`anime:${a.id}`, 1, n);
      const watchRow = h('button', { type: 'button', class: 'dest-row primary', onclick: () => { sh.close(); void import('../anime/watch').then((m) => m.watchEpisode(a, n, `${show} · ${t('episodeN', { n })}`, undefined, back)); } }, icon('play'), h('span', { class: 'grow' }, h('span', null, t(same ? 'watchSameBatch' : 'epWatchNow')), h('small', { class: 'src watch-hint', dir: 'auto' }, same ? same.title : t(getSettings().animeWatchAuto ? 'epWatchNowHint' : 'epWatchPickHint'))));
      foot.before(watchRow);
      void import('../anime/watch').then((m) => m.watchPlan(a, n)).then((plan) => { const hint = watchRow.querySelector('.watch-hint'); if (hint && plan.picked && !same) hint.textContent = t('epWatchContinue', { name: plan.picked.title }); });
      void import('../anime/stream').then((st) => st.streamProviders()).then((ps) => { if (ps.length && sh.el.isConnected) row('globe', t('streamWatch'), t('epOnlineHint'), () => void import('./animeStream').then((m) => m.streamSheet(a, n))); });
      row('download', t('epDownloadBest'), t('epDownloadBestHint'), () => void (async () => {
        const { findBest } = await import('../anime/watch');
        toast(t('watchFinding'));
        const best = await findBest(a, n);
        if (!best) { toast(t('watchNone'), 'error', 5000); torrentSheet(a, n); return; }
        const { addFor } = await import('../anime/auto'); const tk = await addFor({ ...a, title: show } as Anime, best, n);
        void import('../ui/dlFloat').then((m) => m.downloadStarted(tk, best.title)); changed();
      })().catch((e) => toast(String((e as Error).message ?? e), 'error')));
    }
    row('magnet', t('epChoose'), t('epChooseHint'), () => void torrentSheet(a, n, 'stream'));
    if (note) row('note', noted ? t('noteEditEp') : t('noteWriteEp'), t('noteEpHint'), note);
    void packSubRow(sh, `al:${a.id}`, undefined, n).finally(() => sh.body.append(foot));
  })();
}
/** Another player is the default: the subtitle the show's pack gives this episode, shown before it plays, with
 *  «Change»; after a hand-over of this episode, «Wrong subtitle?» too. */
export async function packSubRow(sh: { body: HTMLElement; el: HTMLElement }, key: string, season: number | undefined, n: number): Promise<void> {
  const { canPlayExternally } = await import('./player'); if (!canPlayExternally()) return;
  const s = getSettings(); const outs = Object.values(s.extPlayers ?? {}).flatMap((x) => Object.values(x ?? {}));
  if (s.playerWith === 'app' && !outs.some((v) => v && v !== 'app' && v !== 'ask')) return;
  const PK = await import('../player/subPacks'); const p = PK.packOf(key); if (!p?.on) return;
  let scan: import('../player/subPacks').PackScan; try { scan = await PK.scanPack(p); } catch { return; }
  const draw = () => { const pp = PK.packOf(key) ?? p; const r = PK.fileFor(pp, scan, PK.wantFor(pp, season, n), getSettings().subLangs); return r; };
  const { reasonText } = await import('./subPackSheet'); const { chooseForEpisode, lastHanded } = await import('../player/external/packSubs');
  const name = h('span', { class: 'name', dir: 'auto' }); const why = h('small', { class: 'src pack-why' });
  const fill = () => { const r = draw(); name.textContent = r.file ? r.file.path.split('/').pop() ?? r.file.path : t('extSubNone'); why.textContent = r.file ? reasonText(r.ranked.find((x) => x.file === r.file), r.manual) : ''; };
  const last = lastHanded(); const wrong = last && last.key === key && last.episode === n && (last.season ?? undefined) === season;
  const el = h('div', { class: 'dest-row ep-sub-row' }, icon('subtitles'), h('span', { class: 'grow' }, h('b', null, t('extSubRow')), name, why),
    h('button', { type: 'button', class: 'btn tonal small ep-sub-change', onclick: () => void chooseForEpisode(key, season, n, () => fill()) }, wrong ? t('extWrongSub') : t('extSubChange')));
  fill(); if (sh.el.isConnected) sh.body.append(el);
}

/** The review: every episode's pick shown before anything is added — changeable from the releases that fit —
 *  and, when every pick is clear, added by itself after a short countdown (which can be stopped). */
async function reviewRange(sh: ReturnType<typeof openSheet>, log: HTMLElement, a: Anime, o: Parameters<typeof downloadRange>[1], stopped: () => boolean): Promise<void> {
  const { planRange, addFor } = await import('../anime/auto');
  const rowOf = new Map<number, HTMLElement>();
  const label = (r: TorrentResult) => { const p = parseFilename(r.title); return [r.resolution ?? p.resolution ?? '', r.size ? formatBytes(r.size) : '', `↑${localDigits(r.seeders)}`, p.group ?? r.group ?? '', r.provider].filter(Boolean).join(' · '); };
  const draw = (it: import('../anime/auto').PlanItem) => {
    const el = h('div', { class: 'range-row review s-' + (it.state === 'pick' ? (it.clear ? 'added' : 'unsure') : it.state) },
      h('b', null, localDigits(it.ep)),
      h('span', { class: 'grow' }, h('span', { dir: 'auto' }, it.pick ? it.pick.title : t(it.state === 'have' ? 'downloaded' : it.state === 'filler' ? 'filler' : 'autoNone')), it.pick ? h('small', { class: 'src' }, `${label(it.pick)}${it.clear ? '' : ` · ${t('reviewUnsure')}`}`) : null),
      it.options.length > 1 ? h('button', { type: 'button', class: 'btn text small', onclick: () => { const s2 = openSheet(`${t('episodeN', { n: it.ep })}`, t('close'), { stack: true }); s2.body.append(...it.options.map((r) => h('div', { class: 'result-wrap' }, h('button', { type: 'button', class: 'result-row' + (r === it.pick ? ' best' : ''), onclick: () => { it.pick = r; it.clear = true; s2.close(); const nel = draw(it); rowOf.get(it.ep)?.replaceWith(nel); rowOf.set(it.ep, nel); } }, icon('magnet'), h('span', { class: 'grow', dir: 'auto' }, h('span', { class: 'result-title' }, r.title), h('small', { class: 'src' }, label(r)))), favStar('anime', groupsOfRelease(r))))); } }, t('reviewChange')) : null);
    return el;
  };
  log.replaceChildren(h('p', { class: 'hint' }, t('reviewFinding')));
  const plan = await planRange(a, o, (it) => { const el = draw(it); rowOf.set(it.ep, el); log.append(el); }, stopped);
  log.querySelector('.hint')?.remove();
  const picks = () => plan.filter((x) => x.state === 'pick' && x.pick);
  let timer = 0;
  const addAll = async () => {
    window.clearInterval(timer); let n = 0; sh.actions.replaceChildren(h('div', { class: 'spinner small' }));
    for (const it of picks()) { try { await addFor(a, it.pick!, it.ep); n++; } catch { /* next */ } }
    toast(t('autoRangeDone', { n: countEpisodes(n) })); sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); } }, t('done')));
  };
  const add = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('reviewAdd', { n: countEpisodes(picks().length) })) as HTMLButtonElement;
  add.addEventListener('click', () => void addAll());
  sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', onclick: () => { window.clearInterval(timer); sh.close(); } }, t('cancel')), add);
  if (!picks().length) { add.disabled = true; return; }
  // Every pick clear: added after ten seconds unless stopped or changed (a countdown).
  if (plan.every((x) => x.state !== 'pick' || x.clear)) {
    let left = 10; const note = h('p', { class: 'hint review-count' }); log.prepend(note);
    const tick = () => { note.textContent = t('reviewCountdown', { n: localDigits(left) }); if (left-- <= 0) void addAll(); };
    tick(); timer = window.setInterval(tick, 1000);
    log.addEventListener('click', () => { window.clearInterval(timer); note.remove(); }, { once: true });
  }
}
