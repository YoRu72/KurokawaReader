// Videos → the phone's (or a computer's) own videos: the library by folder — each folder by its real path —, as a tree,
// or all in one list; a list or a grid; the facts each card shows chosen; two sorts with their own directions; pins;
// folders hidden from the library; NEW, the last played lit and scrolled to; Play continuing a folder; a selection with
// its bar (play, copy, move, rename, delete, mark as, share, info, pin, vault); rescanning, a pull at the top too; a fast
// scroller; and Recent, with pictures, a selection, and its folder as the queue. The rules are views/vlib.ts.
import { h, icon, iconButton, toast, openSheet, onLongPress, debounce } from '../ui/dom';
import { menuCards } from './menuCards';
import { emptyPlace } from '../ui/emptyPlace';
import { offerUndo } from '../ui/undo';
import { skeletonRows } from '../ui/cards';
import { t, formatBytes, localDigits } from '../i18n';
import { navigate, back } from '../router';
import { onBack } from '../ui/backstack';
import { searchButton } from '../ui/phoneHeader';
import type { VideosTop } from './videos';
import { ktPlugin, nativePlatform } from '../native';
import { fold } from '../util/arNorm';
import { hear } from '../nativeHear';
import * as L from './vlib';
import { readMem, writeMem, memoryMoved, memoriesMoved, memoryGone } from './vlibMem';
import { canShareWifi, shareWifiItems } from '../downloads/wifishare';
import type { Vid, Mem, LibPrefs } from './vlib';
import type { PlItem } from '../video/playlists';

type Entry = L.WalkEntry;
type JobEv = { id: string; status: 'progress' | 'conflict' | 'done' | 'cancelled' | 'failed'; done?: number; total?: number; files?: number; ofFiles?: number; name?: string; from?: string; to?: string; /** «name: why» lines, not paths. */ failed?: string[]; message?: string; /** (The end) each file that arrived: where it was → the path it was written as («keep both» names it anew). */ placed?: Record<string, string>; /** (A move's end) what is still where it was. */ remaining?: string[] };
type Plug = {
  mediaAccess?(o: { ask?: boolean }): Promise<{ granted: boolean; partial?: boolean }>; mediaVideos?(): Promise<{ videos: Vid[] }>;
  videoThumb?(o: { id: number; path?: string; mtime?: number; size?: number; pos?: number; covers?: boolean }): Promise<{ url: string }>; videoThumbsClear?(): Promise<unknown>;
  videoProbe?(o: { path: string }): Promise<L.Probe>; ffprobe?(o: { path: string }): Promise<{ json: string }>;
  filesList?(o: { path: string; hidden?: boolean }): Promise<{ entries: Entry[] }>; filesRoots?(): Promise<{ roots: { path: string }[] }>; filesRename?(o: { path: string; name: string }): Promise<{ ok: boolean; path: string }>;
  filesJob?(o: { id: string; op: 'copy' | 'move' | 'delete'; paths: string[]; dest?: string; conflict?: string }): Promise<{ id: string }>; filesCancel?(o: { id: string }): Promise<void>; filesAnswer?(o: { id: string; answer: string }): Promise<void>;
  shareFile?(o: { path: string; title: string }): Promise<void>; shareFiles?(o: { paths: string[] }): Promise<void>; openWith?(o: { path: string; mime: string; title: string }): Promise<void>; pickDir?(): Promise<{ dir: string }>;
  addListener?(ev: string, fn: (d: never) => void): unknown;
};
type Desk = { fileUrl?(p: string): Promise<string>; listDir?(p: string): Promise<{ entries: Entry[] }>; filesRename?(o: { path: string; name: string }): Promise<{ ok: boolean; path: string }>; filesJob?: Plug['filesJob']; filesCancel?: Plug['filesCancel']; filesAnswer?: Plug['filesAnswer']; onFilesJob?(cb: (ev: JobEv) => void): () => void; pickDir?(): Promise<unknown>; ffprobe?(p: string): Promise<unknown> };
const plug = () => ktPlugin() as unknown as Plug | null;
const desk = () => (window.kurokawaTools as unknown as Desk | undefined) ?? null;
const dur = (ms: number) => { const s = Math.round(ms / 1000); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`); };
const resName = (w: number, hgt: number) => { const p = Math.min(w, hgt); return p >= 2000 ? '4K' : p >= 1400 ? '1440p' : p >= 1000 ? '1080p' : p >= 700 ? '720p' : p >= 450 ? '480p' : p ? `${p}p` : ''; };
const nid = () => `vl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/* ---------- the library: Android's index, and the folders walked by the app (LIB-29) ---------- */
let cache: Vid[] | null = null;
/** (LIB-02) Let go: the next look reads the library again (new recordings and downloads show). */
export const forgetLibrary = (): void => { cache = null; probed = null; };
/** A folder listed, the phone's or a computer's way; null where neither can. */
export function lister(): ((dir: string) => Promise<Entry[] | null>) | null {
  const p = plug(); if (p?.filesList) return async (d) => (await p.filesList!({ path: d, hidden: true })).entries;
  const d = desk(); if (d?.listDir) return async (x) => ((await d.listDir!(x)).entries ?? []);
  return null;
}
export const hasLibrary = (): boolean => !!plug()?.mediaVideos || (!!lister() && L.libPrefs().roots.length > 0);
export async function library(force = false): Promise<Vid[]> {
  if (cache && !force) return cache;
  const p = plug(); const pr = L.libPrefs();
  let base: Vid[] = p?.mediaVideos ? (await p.mediaVideos()).videos : [];
  const ls = lister();
  if (ls && (pr.roots.length || pr.nomedia || pr.hidden)) {
    const known = new Set(base.map((v) => v.path)); const extra: Vid[] = [];
    if (pr.roots.length) extra.push(...(await L.walk(pr.roots, ls, { hidden: pr.hidden, nomedia: true, known })));
    // (Without roots of its own: the phone's storage walked only for what its index leaves out.)
    if (p?.mediaVideos && (pr.nomedia || pr.hidden)) {
      const root = (await p.filesRoots?.().catch(() => null))?.roots?.[0]?.path ?? '/storage/emulated/0';
      for (const v of extra) known.add(v.path);
      extra.push(...(await L.walk([root], ls, { hidden: pr.hidden, nomedia: pr.nomedia, known, onlyOdd: true, maxDirs: 3000 })));
    }
    base = [...base, ...extra];
  }
  cache = base; follow(base); return base;
}
/** Videos moved or renamed since they were watched get their records back, after the list is up; the rows of those drawn again. */
let onFollowed: ((paths: string[]) => void) | null = null;
let followed: Promise<unknown> = Promise.resolve();
const follow = (vs: Vid[]): void => { followed = import('../player/followFile').then((f) => f.afterLibrary(vs)).then((ps) => { if (ps.length) onFollowed?.(ps); }).catch(() => undefined); };

/* ---------- playing (LIB-03: the whole folder as the queue, each address asked for only when it plays) ---------- */
async function urlOf(path: string): Promise<string | null> { const { localFileUrl } = await import('../player/files'); return localFileUrl(path); }
export async function playList(list: { path: string; name: string }[], i: number, startAt?: number): Promise<void> {
  const v = list[i]; if (!v) return; const url = await urlOf(v.path); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  const playlist = list.map((x, k) => ({ url: k === i ? url : `kt-local:${x.path}`, name: x.name, localPath: x.path }));
  const { openPlayer } = await import('./player'); await openPlayer(url, v.name, { localPath: v.path, playlist, ...(startAt ? { startAt } : {}) });
}

/* ---------- pictures (LIB-31): a cover beside the video, the frame chosen, the phone's or a computer's way ---------- */
const coverCache = new Map<string, Promise<string[]>>();
const dirNames = (dir: string): Promise<string[]> => { let p = coverCache.get(dir); if (!p) { const ls = lister(); p = ls ? ls(dir).then((es) => (es ?? []).filter((e) => !e.dir).map((e) => e.name), () => []) : Promise.resolve([]); coverCache.set(dir, p); if (coverCache.size > 200) coverCache.delete(coverCache.keys().next().value as string); } return p; };
export function thumb(v: { id: number; path: string; mtime: number; size: number; name: string }): HTMLElement {
  const box = h('span', { class: 'video-thumb' }, icon('film'));
  const p = plug(); const d = desk(); const pr = L.libPrefs();
  if (!p?.videoThumb && !d?.fileUrl) return box;
  void import('../ui/thumbs').then((m) => m.lazyThumb(box, `v:${v.id}:${v.path}:${v.mtime}:${v.size}:${pr.thumbPos}:${pr.covers ? 1 : 0}:${localStorage.getItem('kt.videos.thumbGen') ?? ''}`, async () => {
    if (p?.videoThumb) return (await p.videoThumb({ id: v.id, path: v.path, mtime: v.mtime, size: v.size, pos: pr.thumbPos, covers: pr.covers })).url || null;
    if (pr.covers) { const c = L.coverFor(v.name, await dirNames(L.dirOf(v.path))); if (c) return d!.fileUrl!(`${L.dirOf(v.path)}/${c}`); }
    const u = await d!.fileUrl!(v.path); return m.drawThumb(u, v.name, 320);
  }, (u) => m.placeImg(box, u)));
  return box;
}

/* ---------- the facts read from inside a file (LIB-15/32), kept by path, time and size ---------- */
const PROBE = 'kt.videos.probe'; let probed: Record<string, { s: string[]; f: number }> | null = null;
const probeKey = (v: Vid) => `${v.path}|${v.mtime}|${v.size}`;
const probeStore = () => { if (!probed) { try { probed = JSON.parse(localStorage.getItem(PROBE) ?? '{}'); } catch { probed = {}; } } return probed!; };
const saveProbes = debounce(() => { const s = probeStore(); const ks = Object.keys(s); if (ks.length > 3000) for (const k of ks.slice(0, ks.length - 3000)) delete s[k]; try { localStorage.setItem(PROBE, JSON.stringify(s)); } catch { /* full */ } }, 800);
export const clearProbes = (): void => { probed = {}; try { localStorage.removeItem(PROBE); } catch { /* */ } };
export async function probe(path: string, full = false): Promise<L.Probe | null> {
  const p = plug(); const d = desk();
  // (The full sheet asks ffprobe first — every codec, ASS and PGS too —; the list the phone's own quick reader.)
  if (full && p?.ffprobe) { try { const r = L.fromFfprobe(JSON.parse((await p.ffprobe({ path })).json)); if (r.streams.length) return r; } catch { /* below */ } }
  if (p?.videoProbe) { try { const r = await p.videoProbe({ path }); if (Array.isArray(r?.streams)) return r; } catch { /* below */ } }
  if (d?.ffprobe) { try { const j = await d.ffprobe(path); const r = L.fromFfprobe(typeof j === 'string' ? JSON.parse(j) : j); if (r.streams.length) return r; } catch { /* none */ } }
  return null;
}
let probing = 0; const probeQ: (() => Promise<void>)[] = [];
const pump = () => { while (probing < 2 && probeQ.length) { probing++; void probeQ.shift()!().finally(() => { probing--; pump(); }); } };
function factsOf(v: Vid, put: (f: { s: string[]; f: number }) => void): void {
  const s = probeStore(); const k = probeKey(v); if (s[k]) { put(s[k]); return; }
  if (!plug()?.videoProbe && !desk()?.ffprobe) return;
  probeQ.push(async () => { const r = await probe(v.path); if (!r) return; const f = L.probeFacts(r); s[k] = { s: f.subs, f: f.fps }; saveProbes(); put(s[k]); }); pump();
}

/* ---------- choosing several, and the playlist they go to ---------- */
/** A mouse's right click, not a finger's hold (Android sends «contextmenu» for that too). */
const rightClick = (e: Event): boolean => e.type === 'contextmenu' && matchMedia('(pointer: fine)').matches;
const plItem = (v: Vid): PlItem => ({ path: v.path, name: v.name, duration: v.duration / 1000, added: v.mtime });
const addToPlaylist = (items: PlItem[], done?: () => void): void => void import('./videoPlaylists').then((m) => m.addToPlaylistSheet(items, undefined, done));

/* ---------- the view ---------- */
type Ctx = { out: HTMLElement; folder?: string; offs: (() => void)[]; top?: VideosTop };
/** `top`: a phone's bar, which takes the search, the order and the rest of the tools of this page. */
export async function localView(out: HTMLElement, route: { folder?: string }, offs: (() => void)[], top?: VideosTop): Promise<void> {
  const p = plug(); const ls = lister();
  if (!p?.mediaVideos && !(ls && L.libPrefs().roots.length)) { out.append(noIndex(out, route, offs, top)); return; }
  if (p?.mediaVideos) {
    const acc: { granted: boolean; partial?: boolean } = await p.mediaAccess?.({}).catch(() => ({ granted: false })) ?? { granted: false };
    if (!acc.granted && !acc.partial) {
      const ask = h('button', { type: 'button', class: 'btn primary', onclick: async () => { await p.mediaAccess?.({ ask: true }); for (let k = 0; k < 60; k++) { await new Promise((r) => setTimeout(r, 1000)); const a = await p.mediaAccess?.({}).catch(() => null); if (a?.granted || a?.partial) { forgetLibrary(); out.replaceChildren(); void localView(out, route, offs); return; } } } }, icon('key'), t('videosAllow'));
      out.append(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('playCircle')), h('p', null, t('videosAllowWhy')), ask)); return;
    }
    if (acc.partial) out.append(h('p', { class: 'hint' }, t('videosPartial'), ' ', h('button', { type: 'button', class: 'btn text small', onclick: () => void p.mediaAccess?.({ ask: true }) }, t('videosAllowMore'))));
  }
  const body = h('div', { class: 'vlib' }); const skel = skeletonRows(6); out.append(body, skel);
  try { await library(); } catch (e) { out.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); return; }
  skel.remove();
  drawLib(body, { out, folder: route.folder, offs, top });
}
/** No media index (a computer, the browser): a file opened, or folders added to make a library (LIB-29). */
function noIndex(out: HTMLElement, route: { folder?: string }, offs: (() => void)[], top?: VideosTop): HTMLElement {
  const can = !!lister() && !!(desk()?.pickDir || plug()?.pickDir);
  // (One main way on — a folder, where the app can read one —, the other beside it.)
  return h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('playCircle')), h('h2', null, t('videosEmptyTitle')), h('p', null, t(can ? 'videosEmptyFolder' : 'videosNoIndex')),
    h('div', { class: 'actions' }, ...(can ? [h('button', { type: 'button', class: 'btn primary', onclick: async () => { const d = await pickDir(); if (!d) return; L.setLibPrefs({ roots: [...L.libPrefs().roots, d] }); forgetLibrary(); out.replaceChildren(); void localView(out, route, offs, top); } }, icon('folderPlus'), t('vlAddRoot'))] : []),
      h('button', { type: 'button', class: can ? 'btn tonal' : 'btn primary', onclick: () => (document.querySelector('.videos-view input[type=file]') as HTMLInputElement)?.click() }, icon('upload'), t('videosOpenFile'))));
}
export async function pickDir(): Promise<string | null> {
  // (A memory card's or a USB drive's folder comes back as a content: address, which no path reaches: said, not silent.)
  const p = plug(); if (p?.pickDir) { try { const r = await p.pickDir(); if (r.dir?.startsWith('content:')) { toast(t('vlPickNotPath'), 'error'); return null; } return r.dir || null; } catch { return null; } }
  const d = desk(); if (d?.pickDir) { const r = await d.pickDir().catch(() => null) as string | { dir?: string; path?: string } | null; return typeof r === 'string' ? r : r?.dir ?? r?.path ?? null; }
  return null;
}

function drawLib(body: HTMLElement, c: Ctx): void {
  let pr = L.libPrefs(); const isAll = () => L.visible(cache ?? [], pr.excluded);
  // (An address of before LIB-01 — a folder's bare name —: the first folder of that name.)
  let folder = c.folder; if (folder !== undefined && !folder.includes('/') && !folder.includes('\\')) folder = L.groupFolders(isAll()).find((f) => f.name === folder)?.key ?? folder;
  const view = pr.view; const inTree = view === 'tree'; const viewKey = view;
  const picks: L.Picks = { sel: new Set(), anchor: '' }; const sel = picks.sel; let selOn = false;
  const search = h('input', { type: 'search', class: 'settings-search', placeholder: folder !== undefined ? t('vlSearchIn') : t('vlSearchAll'), 'aria-label': t('videosSearch') }) as HTMLInputElement;
  let searchAll = folder === undefined;
  const scopeChip = folder !== undefined ? h('button', { type: 'button', class: 'chip vl-scope', 'aria-pressed': 'false', onclick: () => { searchAll = !searchAll; scopeChip!.classList.toggle('on', searchAll); scopeChip!.setAttribute('aria-pressed', String(searchAll)); draw(); } }, icon('globe'), t('vlSearchEverywhere')) : null;
  const list = h('div', { class: 'videos-list vl-list' });
  const applyLayout = () => { list.classList.toggle('vl-grid', pr.layout === 'grid'); list.classList.toggle('vl-full', pr.fullNames); list.style.setProperty('--vl-cols-p', String(pr.colsPortrait)); list.style.setProperty('--vl-cols-l', String(pr.colsLandscape)); };
  const order = iconButton('sort', t('vlViewOptions'), () => void viewSheet(() => { pr = L.libPrefs(); if (pr.view !== view) { navigate(location.hash.slice(1), true); return; } applyLayout(); draw(); }));
  const setUp = () => void import('./videosLibSettings').then((m) => m.librarySettings(() => { pr = L.libPrefs(); forgetLibrary(); void rescan(); }));
  const tools = h('div', { class: 'videos-tools' }, search, ...(c.top ? [] : [order, iconButton('refresh', t('vlRescan'), () => void rescan()), iconButton('settings', t('vlSettings'), setUp)]));
  const rescan = async () => { list.replaceChildren(skeletonRows(4)); forgetLibrary(); try { await library(true); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } draw(); toast(t('vlRescanned', { n: localDigits((cache ?? []).length) })); };
  // (LIB-02) Pulled down at the top: the library read again.
  pullToRefresh(body, rescan, c.offs);
  // Where the folder is: its name, its path when asked for (LIB-14), and the steps of the tree (LIB-30).
  const crumb = folder !== undefined ? crumbs(folder, inTree) : null;
  const playHead = h('button', { type: 'button', class: 'btn tonal small vl-play-head', hidden: true }, icon('play'), t('vlPlay'));
  const fab = h('button', { type: 'button', class: 'vl-fab', hidden: true, 'aria-label': t('vlPlay'), title: t('vlPlay') }, icon('play'));
  const selBar = h('div', { class: 'vl-selbar', hidden: true, role: 'toolbar', 'aria-label': t('vlSelection') });
  const scroller = fastScroller(list, c.offs);
  const toolsRow = h('div', { class: 'row vl-tools-row' }, tools);
  // (A phone: the search opens under the bar from its button there, and goes with its words when closed.)
  if (c.top) {
    const open = (on: boolean) => { toolsRow.hidden = !on; if (scopeChip) scopeChip.hidden = !on; find.draw(); if (on) search.focus(); else if (search.value) { search.value = ''; draw(); } };
    const find = searchButton(() => !toolsRow.hidden, open); c.offs.push(find.dispose); toolsRow.hidden = true; if (scopeChip) scopeChip.hidden = true;
    c.top.set([find.el, order], [['refresh', t('vlRescan'), () => void rescan()], ['settings', t('vlSettings'), setUp]]);
  }
  body.replaceChildren(...(crumb ? [crumb] : []), toolsRow, ...(scopeChip ? [h('div', { class: 'chips vl-chips' }, scopeChip, playHead)] : [h('div', { class: 'chips vl-chips' }, playHead)]), list, fab, selBar, scroller.el);
  applyLayout();

  // ---- drawing, a slice at a time (a folder of a thousand opens as fast as one of twenty)
  let moreIo: IntersectionObserver | null = null; c.offs.push(() => moreIo?.disconnect());
  let shown: Vid[] = [];
  const fill = (els: (() => HTMLElement)[], head: HTMLElement[] = []) => {
    moreIo?.disconnect(); moreIo = null; let n = Math.min(els.length, 120);
    list.replaceChildren(...head, ...els.slice(0, n).map((f) => f()));
    if (n >= els.length || typeof IntersectionObserver !== 'function') { if (n < els.length) list.append(...els.slice(n).map((f) => f())); scroller.update(); return; }
    const more = h('div', { class: 'videos-more', 'aria-hidden': 'true' }); list.append(more);
    const step = (to: number) => { const m = Math.min(els.length, to); more.before(...els.slice(n, m).map((f) => f())); n = m; if (n >= els.length) { moreIo?.disconnect(); moreIo = null; more.remove(); } scroller.update(); };
    moreIo = new IntersectionObserver((es) => { if (!es.some((x) => x.isIntersecting)) return; step(n + 100); if (moreIo) { moreIo.unobserve(more); moreIo.observe(more); } }, { rootMargin: '1500px 0px' });
    moreIo.observe(more); scroller.wantAll = () => step(els.length);
  };
  const draw = () => {
    const all = isAll(); const mem = readMem(); const mk = L.marks(); const pinned = L.pins(viewKey, pr.pinsIsolate); const q = search.value.trim();
    shown = []; fab.hidden = true; playHead.hidden = true;
    const vidEls = (vs: Vid[]) => { const sorted = L.pinnedFirst(L.sortVids(vs, pr.videoSort, pr.videoAsc), (v) => v.path, pinned); shown = sorted; return sorted.map((v) => () => videoEl(v, sorted, mem, mk, pinned)); };
    if (q) {
      const r = L.search(all, q, fold, searchAll ? undefined : folder);
      const els = [...L.sortFolders(r.folders, pr.folderSort, pr.folderAsc).map((f) => () => folderEl({ path: f.key, name: f.name, count: f.count, size: f.size, length: f.length, newest: f.newest, sample: f.vids[0] }, pinned)), ...vidEls(r.vids)];
      if (els.length) fill(els); else { moreIo?.disconnect(); list.replaceChildren(h('p', { class: 'empty small' }, t('noResults'))); }
      return;
    }
    if (folder !== undefined && !inTree) { const els = vidEls(all.filter((v) => L.dirKey(v) === folder)); fill(els.length ? els : [() => h('p', { class: 'empty small' }, t('videosNone'))]); afterDraw(mem); return; }
    if (view === 'all') { fill(vidEls(all)); afterDraw(mem); return; }
    if (inTree) {
      const at = folder ?? L.treeRoot(all); const tr = L.treeAt(all, at, pr.flatten);
      const fs = L.pinnedFirst(L.sortFolders(tr.dirs.map((d) => ({ key: d.path, name: d.name, vids: [d.sample], count: d.count, size: d.size, length: d.length, newest: d.newest })), pr.folderSort, pr.folderAsc), (f) => f.key, pinned);
      const node = new Map(tr.dirs.map((d) => [d.path, d]));
      const els = [...fs.map((f) => () => folderEl(node.get(f.key)!, pinned)), ...vidEls(tr.vids)];
      fill(els.length ? els : [() => h('p', { class: 'empty small' }, t('videosNone'))]); afterDraw(mem); return;
    }
    const fs = L.pinnedFirst(L.sortFolders(L.groupFolders(all), pr.folderSort, pr.folderAsc), (f) => f.key, pinned);
    fill(fs.length ? fs.map((f) => () => folderEl({ path: f.key, name: f.name, count: f.count, size: f.size, length: f.length, newest: f.newest, sample: L.sortVids(f.vids, 'date', false)[0] }, pinned)) : [() => h('p', { class: 'empty small' }, t('videosNone'))]);
  };
  // (LIB-23/24) A folder's Play — the one played last, else the first —, its row lit and scrolled to once.
  let scrolled = false;
  const afterDraw = (mem: Record<string, Mem>) => {
    if (!shown.length) return; const at = L.playTarget(shown, mem); if (at < 0) return;
    const go = () => void playList(shown, at);
    if (pr.playButton === 'fab') { fab.hidden = false; fab.onclick = go; } else if (pr.playButton === 'header') { playHead.hidden = false; playHead.onclick = go; }
    if (pr.autoScroll && !scrolled) { scrolled = true; const l = L.lastPlayed(shown, mem); if (l) { const i = shown.indexOf(l); if (i > 100) scroller.wantAll?.(); requestAnimationFrame(() => list.querySelector<HTMLElement>(`[data-path="${CSS.escape(l.path)}"]`)?.scrollIntoView({ block: 'center' })); } }
  };
  const folderEl = (n: L.Node, pinned: string[]): HTMLElement => {
    const ff = pr.fieldsF; const facts = [ff.count ? t('videosCount', { n: localDigits(n.count) }) : '', ff.length && n.length ? dur(n.length) : '', ff.size ? formatBytes(n.size) : '', ff.date && n.newest ? new Date(n.newest).toLocaleDateString() : ''].filter(Boolean).join(' · ');
    const pin = pinned.includes(n.path);
    const el = h('button', { type: 'button', class: 'video-folder' + (pin ? ' pinned' : ''), 'data-path': n.path, onclick: () => navigate(`/videos?tab=phone&folder=${encodeURIComponent(n.path)}`) },
      pr.fieldsV.thumb ? thumb(n.sample) : h('span', { class: 'video-thumb' }, icon('folder')),
      h('span', { class: 'grow' }, h('b', { dir: 'auto' }, n.name), facts ? h('small', { class: 'src' }, facts) : null, ff.path ? h('small', { class: 'src vl-path', dir: 'ltr' }, n.path) : null),
      pin ? h('span', { class: 'vl-pin', title: t('vlPinned') }, icon('pin')) : null, icon('chevronRight'));
    onLongPress(el, (ev) => folderMenu(n, ev));
    return el;
  };
  const videoEl = (v: Vid, inList: Vid[], mem: Record<string, Mem>, mk: Record<string, L.Mark>, pinned: string[]): HTMLElement => {
    const m = mem[v.path]; const f = m?.watched ? 1 : m && m.duration ? Math.min(1, m.pos / m.duration) : 0; const fv = pr.fieldsV;
    const last = pr.highlight && L.lastPlayed(inList, mem) === v; const pin = pinned.includes(v.path);
    const tb = fv.thumb ? thumb(v) : null;
    if (tb) { if (fv.length && v.duration) tb.append(h('i', { class: 'video-dur' }, dur(v.duration))); if (fv.progress && f > 0) tb.append(h('i', { class: 'video-prog', style: { width: `${f * 100}%` } })); }
    const badges = h('span', { class: 'vl-badges' }, ...(pr.newLabel && L.isNew(v, m, mk[v.path], pr.newDays) ? [h('i', { class: 'vl-new' }, t('vlNew'))] : []), ...(pin ? [h('i', { class: 'vl-pin' }, icon('pin'))] : []));
    const res = h('span', { class: 'vf' }, fv.res ? resName(v.width, v.height) : ''); const subs = h('span', { class: 'vl-subs' });
    const facts = h('small', { class: 'src' }, ...[fv.ext ? L.extOf(v.name).toUpperCase() : '', fv.size ? formatBytes(v.size) : '', fv.date ? new Date(v.mtime).toLocaleDateString() : '', !fv.thumb && fv.length && v.duration ? dur(v.duration) : '', m?.watched ? t('videosWatched') : f > 0 ? t('videosLeftAt', { t: dur(m!.pos * 1000) }) : ''].filter(Boolean).map((x) => h('span', { class: 'vf' }, x)));
    if (fv.res && res.textContent) facts.prepend(res);
    if (fv.subs || fv.fps) {
      if (fv.subs) void dirNames(L.dirKey(v)).then((names) => { const ext = L.subsFor(v.name, L.subsIndex(names)); if (ext.length) subs.prepend(...ext.map((x) => h('i', { class: 'vl-chip ext', title: t('vlSubsBeside') }, x))); });
      factsOf(v, (x) => { if (fv.fps && x.f && fv.res) { if (!res.textContent) facts.prepend(res); res.textContent = (resName(v.width, v.height) || '') + L.fpsLabel(x.f); } if (fv.subs && x.s.length) subs.append(...x.s.map((s) => h('i', { class: 'vl-chip in', title: t('vlSubsInside') }, s))); });
    }
    const row = h('div', { class: 'video-row' + (m?.watched ? ' seen' : '') + (last ? ' vl-last' : '') + (pin ? ' pinned' : '') + (sel.has(v.path) ? ' sel' : ''), 'data-path': v.path, role: 'button', tabindex: '0', 'aria-selected': selOn ? String(sel.has(v.path)) : null },
      tb, h('span', { class: 'grow' }, h('b', { dir: 'auto' }, v.name), badges.childNodes.length ? badges : null, facts, fv.subs ? subs : null),
      iconButton('more', t('more'), (e) => { e.stopPropagation(); videoMenu(v, inList, e); }));
    row.addEventListener('click', (e) => { const by = L.clickPick(e as MouseEvent) ?? (selOn ? 'one' : null); if (by) { choose(v.path, by); return; } void playList(inList, inList.indexOf(v)); });
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target === row) row.click(); });
    // (A finger's hold selects, as Files does, and the next hold everything up to there; a mouse's right click opens the row's menu.)
    onLongPress(row, (e) => { const right = rightClick(e); if (right && !selOn) { videoMenu(v, inList, e); return; } choose(v.path, right ? 'one' : 'run'); });
    return row;
  };

  // ---- the selection (LIB-18) and its bar
  const choose = (p: string, by: L.PickBy) => { L.pick(picks, shown.map((v) => v.path), p, by); selOn = sel.size > 0; paintSel(); };
  const paintSel = () => {
    list.querySelectorAll<HTMLElement>('.video-row[data-path]').forEach((r) => { const on = sel.has(r.dataset.path!); r.classList.toggle('sel', on); r.setAttribute('aria-selected', selOn ? String(on) : 'false'); });
    selBar.hidden = !selOn; body.classList.toggle('vl-selecting', selOn); if (!selOn) return;
    const vs = shown.filter((v) => sel.has(v.path)); const one = vs.length === 1 ? vs[0] : null;
    const b = (ic: string, label: string, run: () => void) => h('button', { type: 'button', class: 'vl-selbtn', title: label, 'aria-label': label, onclick: run }, icon(ic), h('span', null, label));
    selBar.replaceChildren(h('span', { class: 'vl-selcount', dir: 'auto' }, t('vlSelected', { n: localDigits(vs.length), of: localDigits(shown.length) })),
      b('play', t('vlPlaySelected'), () => { const l = vs; leave(); void playList(l, 0); }),
      b('list', t('plAddTo'), () => addToPlaylist(vs.map(plItem), leave)),
      ...(canJobs() ? [b('copy', t('filesCopy'), () => void fileJob('copy', vs, leave)), b('scissors', t('filesMove'), () => void fileJob('move', vs, leave))] : []),
      ...(one && canRename() ? [b('pen', t('rename'), () => renameSheet(one, leave))] : []),
      ...(canJobs() ? [b('trash', t('delete'), () => deleteSheet(vs, leave))] : []),
      b('check', t('vlMarkAs'), () => markSheet(vs, () => { leave(); })),
      ...(plug()?.shareFile ? [b('share', t('share'), () => { leave(); void share(vs); })] : []),
      ...(canShareWifi() ? [b('wifi', t('wifiShare'), () => { leave(); void shareWifiItems(vs); })] : []),
      b('info', t('details'), () => (one ? void mediaInfoSheet(one.path, one.name, one.size) : summarySheet(vs))),
      b('pin', t('vlPin'), () => { for (const v of vs) L.togglePin(v.path, viewKey, pr.pinsIsolate); leave(); }),
      ...(plug() ? [b('lock', t('vaultLock'), () => void toVault(vs.map((v) => v.path), leave))] : []),
      b('copy', t('filesCopyPath'), () => { void navigator.clipboard?.writeText(vs.map((v) => v.path).join('\n')); toast(t('copied')); leave(); }),
      b('grid', t('vlSelectAll'), () => { for (const v of shown) sel.add(v.path); paintSel(); }),
      b('swap', t('vlInvert'), () => { for (const v of shown) if (sel.has(v.path)) sel.delete(v.path); else sel.add(v.path); if (!sel.size) selOn = false; paintSel(); }),
      b('close', t('close'), leave));
  };
  const leave = () => { sel.clear(); selOn = false; paintSel(); forgetLibraryIfChanged(); };
  const forgetLibraryIfChanged = () => { if (changed) { changed = false; void rescan(); } else draw(); };
  let changed = false; onChanged = () => { changed = true; };
  c.offs.push(onBack(() => { if (!body.isConnected || !selOn) return false; leave(); return true; }, 'selection', 'videos selection'));
  onFollowed = (ps) => { const mem = readMem(), mk = L.marks(), pinned = L.pins(viewKey, pr.pinsIsolate); for (const v of shown) if (ps.includes(v.path)) list.querySelector(`.video-row[data-path="${CSS.escape(v.path)}"]`)?.replaceWith(videoEl(v, shown, mem, mk, pinned)); if (!search.value.trim()) afterDraw(mem); };
  c.offs.push(() => { onChanged = null; onFollowed = null; });

  // ---- a folder's own menu: play it, pin it, hide it from the library, its facts
  const folderMenu = (n: L.Node, at?: Event) => {
    const sh = openSheet(n.name, t('close'), { at }); const vs = L.sortVids(isAll().filter((v) => L.under(L.dirKey(v), n.path)), pr.videoSort, pr.videoAsc);
    const M = menuCards(sh); const { row } = M.card(), more = M.card();
    const pinOn = L.pins(viewKey, pr.pinsIsolate).includes(n.path);
    row('play', t('vlPlayFolder'), () => void playList(vs, Math.max(0, L.playTarget(vs, readMem()))));
    row('pin', pinOn ? t('vlUnpin') : t('vlPin'), () => { L.togglePin(n.path, viewKey, pr.pinsIsolate); draw(); });
    row('eyeOff', t('vlHideFolder'), () => { const was = L.libPrefs().excluded; pr = L.setLibPrefs({ excluded: [...was, n.path] }); draw(); offerUndo(t('vlHidden', { name: n.name }), () => { pr = L.setLibPrefs({ excluded: was }); draw(); }, () => { pr = L.setLibPrefs({ excluded: [...was, n.path] }); draw(); }); });
    if (plug()) more.row('lock', t('vaultLock'), () => void toVault(vs.map((v) => v.path), forgetLibraryIfChanged));
    more.row('info', t('details'), () => summarySheet(vs, n.path));
  };
  // ---- one video's menu (also on a computer's right click)
  const videoMenu = (v: Vid, inList: Vid[], at?: Event) => {
    const sh = openSheet(v.name, t('close'), { at });
    const M = menuCards(sh); const top = M.card(), marks = M.card(), file = M.card(t('tmFile'), 'file'), last = M.card();
    const mem = readMem(); const pinOn = L.pins(viewKey, pr.pinsIsolate).includes(v.path);
    top.tile('play', t('play'), () => void playList(inList, inList.indexOf(v)));
    if (mem[v.path]?.pos) top.tile('refresh', t('videosFromStart'), () => { const m = readMem(); if (m[v.path]) { m[v.path] = { ...m[v.path], pos: 0 }; writeMem(m); } void playList(inList, inList.indexOf(v)); });
    top.tile('list', t('plAddTo'), () => addToPlaylist([plItem(v)]));
    if (plug()?.shareFile) top.tile('share', t('share'), () => void share([v]));
    if (canShareWifi()) top.tile('wifi', t('wifiShare'), () => void shareWifiItems([v]));
    marks.row('check', t('vlMarkAs'), () => markSheet([v], draw));
    marks.row('pin', pinOn ? t('vlUnpin') : t('vlPin'), () => { L.togglePin(v.path, viewKey, pr.pinsIsolate); draw(); });
    marks.row('grid', t('vlSelect'), () => { sel.clear(); choose(v.path, 'one'); });
    // (A rename, a copy, a move, a deletion or the vault let the library go: read again, not drawn from nothing.)
    if (ktPlugin()) file.row('external', t('openWithPlayer'), () => void plug()?.openWith?.({ path: v.path, mime: 'video/*', title: v.name }));
    if (canRename()) file.row('pen', t('rename'), () => renameSheet(v, forgetLibraryIfChanged));
    if (canJobs()) { file.row('copy', t('filesCopy'), () => void fileJob('copy', [v], forgetLibraryIfChanged)); file.row('scissors', t('filesMove'), () => void fileJob('move', [v], forgetLibraryIfChanged)); }
    if (plug()) file.row('lock', t('vaultLock'), () => void toVault([v.path], forgetLibraryIfChanged));
    file.row('link', t('filesCopyPath'), () => { void navigator.clipboard?.writeText(v.path); toast(t('copied')); });
    file.row('info', t('details'), () => void mediaInfoSheet(v.path, v.name, v.size));
    if (canJobs()) last.row('trash', t('delete'), () => deleteSheet([v], forgetLibraryIfChanged), { danger: true });
  };

  search.addEventListener('input', debounce(() => { if (body.isConnected) draw(); }, 150));
  // (A phone's field goes with its words, in the one step of its button above.)
  if (!c.top) c.offs.push(onBack(() => { if (!body.isConnected || !search.value) return false; search.value = ''; draw(); return true; }, 'search', 'videos search'));
  draw();
}
let onChanged: (() => void) | null = null;
const changedNow = () => { forgetLibrary(); onChanged?.(); };

/** (LIB-30) Up one step: in the tree the folder above (past the ones the tree passes through), else the library's top. */
export function parentRoute(folder: string): string {
  const top = '/videos?tab=phone'; const pr = L.libPrefs(); if (pr.view !== 'tree' || !cache) return top;
  const all = L.visible(cache, pr.excluded); const root = L.treeRoot(all); if (!L.under(folder, root) || folder === root) return top;
  let p = L.dirOf(folder);
  while (p && p !== root && L.under(p, root) && pr.flatten) { const tr = L.treeAt(all, p, false); if (tr.vids.length || tr.dirs.length !== 1) break; p = L.dirOf(p); }
  return !p || p === root || !L.under(p, root) ? top : `${top}&folder=${encodeURIComponent(p)}`;
}
/** Where the folder is: back up, its name; in the tree its steps from the top (LIB-30), the path when asked for. */
function crumbs(folder: string, tree: boolean): HTMLElement {
  const pr = L.libPrefs(); const name = L.baseOf(folder) || folder;
  if (!tree) return h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), () => back('/videos?tab=phone')), h('span', { class: 'grow vl-crumb-name' }, h('b', { dir: 'auto' }, name), pr.fieldsF.path ? h('small', { class: 'src vl-path', dir: 'ltr' }, folder) : null));
  const root = L.treeRoot(L.visible(cache ?? [], pr.excluded)); const rel = L.under(folder, root) ? folder.slice(root === '/' ? 0 : root.length).replace(/^[\\/]/, '') : folder; const parts = rel ? rel.split(/[\\/]/) : [];
  const sep = folder.includes('\\') ? '\\' : '/'; // (a computer's own separator kept in the steps' paths)
  const steps = [h('button', { type: 'button', class: 'chip', onclick: () => navigate('/videos?tab=phone') }, icon('storage'), L.baseOf(root) || '/'), ...parts.map((p, i) => { const to = root === '/' ? (/^[A-Za-z]:$/.test(parts[0] ?? '') ? '' : '/') + parts.slice(0, i + 1).join(sep) : `${root}${sep}${parts.slice(0, i + 1).join(sep)}`; return h('button', { type: 'button', class: 'chip' + (i === parts.length - 1 ? ' on' : ''), dir: 'auto', onclick: () => navigate(`/videos?tab=phone&folder=${encodeURIComponent(to)}`) }, p); })];
  return h('div', { class: 'row videos-crumb vl-tree-crumb' }, iconButton('back', t('back'), () => back(parentRoute(folder))), h('nav', { class: 'vl-steps', 'aria-label': t('vlPathSteps') }, ...steps), pr.treePath ? h('small', { class: 'src vl-path', dir: 'ltr' }, folder) : null);
}

/* ---------- pull to refresh (LIB-02): a phone's pull down at the top of the list ---------- */
function pullToRefresh(el: HTMLElement, run: () => Promise<void>, offs: (() => void)[]): void {
  let y0 = -1; let pulled = 0; const tip = h('div', { class: 'vl-pull', 'aria-hidden': 'true' }, icon('refresh')); el.prepend(tip);
  const top = () => { let s: HTMLElement | null = el; while (s && s !== document.body) { if (s.scrollTop > 0) return false; s = s.parentElement; } return (document.scrollingElement?.scrollTop ?? 0) <= 0; };
  const start = (e: TouchEvent) => { y0 = top() && e.touches.length === 1 ? e.touches[0].clientY : -1; pulled = 0; };
  const move = (e: TouchEvent) => { if (y0 < 0) return; pulled = Math.max(0, e.touches[0].clientY - y0); tip.style.height = `${Math.min(64, pulled / 2)}px`; tip.classList.toggle('ready', pulled > 140); };
  const end = () => { if (y0 >= 0 && pulled > 140) void run(); y0 = -1; pulled = 0; tip.style.height = '0'; tip.classList.remove('ready'); };
  el.addEventListener('touchstart', start, { passive: true }); el.addEventListener('touchmove', move, { passive: true }); el.addEventListener('touchend', end); el.addEventListener('touchcancel', end);
  offs.push(() => { el.removeEventListener('touchstart', start); el.removeEventListener('touchmove', move); el.removeEventListener('touchend', end); });
}

/* ---------- the fast scroller (LIB-33): a thumb at the side to drag through a long list ---------- */
function fastScroller(list: HTMLElement, offs: (() => void)[]): { el: HTMLElement; update: () => void; wantAll?: () => void } {
  const thumbEl = h('div', { class: 'vl-fast-thumb', role: 'scrollbar', 'aria-orientation': 'vertical', 'aria-label': t('vlFastScroll'), tabindex: '-1' });
  const el = h('div', { class: 'vl-fast', hidden: true }, thumbEl); const api = { el, update: () => undefined as void, wantAll: undefined as undefined | (() => void) };
  const sc = (): HTMLElement => { let s: HTMLElement | null = list.parentElement; while (s && s !== document.body) { const o = getComputedStyle(s).overflowY; if ((o === 'auto' || o === 'scroll') && s.scrollHeight > s.clientHeight) return s; s = s.parentElement; } return (document.scrollingElement as HTMLElement) ?? document.documentElement; };
  const paint = () => { const s = sc(); const long = list.children.length > 60 && s.scrollHeight > s.clientHeight * 3; el.hidden = !long; if (!long) return; const f = s.scrollTop / Math.max(1, s.scrollHeight - s.clientHeight); thumbEl.style.top = `${f * 100}%`; };
  api.update = () => requestAnimationFrame(paint);
  let host: HTMLElement | Document | null = null; const onScroll = () => { paint(); el.classList.add('on'); clearTimeout(hideT); hideT = window.setTimeout(() => { if (!dragging) el.classList.remove('on'); }, 1200); }; let hideT = 0; let dragging = false;
  requestAnimationFrame(() => { const s = sc(); host = s === document.scrollingElement ? document : s; host.addEventListener('scroll', onScroll, { passive: true }); paint(); });
  const toY = (y: number) => { const r = el.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (y - r.top) / r.height)); const s = sc(); s.scrollTop = f * (s.scrollHeight - s.clientHeight); paint(); };
  thumbEl.addEventListener('pointerdown', (e) => { dragging = true; api.wantAll?.(); thumbEl.setPointerCapture(e.pointerId); el.classList.add('on', 'drag'); e.preventDefault(); });
  thumbEl.addEventListener('pointermove', (e) => { if (dragging) toY(e.clientY); });
  const stop = () => { dragging = false; el.classList.remove('drag'); }; thumbEl.addEventListener('pointerup', stop); thumbEl.addEventListener('pointercancel', stop);
  offs.push(() => host?.removeEventListener('scroll', onScroll));
  return api;
}

/* ---------- file operations (LIB-19): the Files add-on's jobs, from the library ---------- */
const jobsApi = (): { job: NonNullable<Plug['filesJob']>; cancel: NonNullable<Plug['filesCancel']>; answer: NonNullable<Plug['filesAnswer']>; listen: (fn: (e: JobEv) => void) => Promise<{ remove(): void }> } | null => {
  const p = plug(); if (p?.filesJob && p.filesCancel && p.filesAnswer) return { job: p.filesJob.bind(p), cancel: p.filesCancel.bind(p), answer: p.filesAnswer.bind(p), listen: (fn) => hear(p as never, 'files', fn) };
  const d = desk(); if (d?.filesJob && d.filesCancel && d.filesAnswer && d.onFilesJob) return { job: d.filesJob, cancel: d.filesCancel, answer: d.filesAnswer, listen: async (fn) => ({ remove: d.onFilesJob!(fn) }) };
  return null;
};
export const canJobs = (): boolean => !!jobsApi();
export const canRename = (): boolean => !!(plug()?.filesRename || desk()?.filesRename);
/** Whether each file is still there (false: gone; missing: could not be told). */
async function stillThere(paths: string[]): Promise<Record<string, boolean>> {
  const fx = (plug() ?? desk()) as unknown as { filesStat?(o: { path: string; shallow?: boolean }): Promise<{ exists?: boolean }> } | null; const out: Record<string, boolean> = {};
  if (!fx?.filesStat) return out;
  for (let i = 0; i < paths.length; i += 8) await Promise.all(paths.slice(i, i + 8).map(async (p) => { try { const r = await fx.filesStat!({ path: p, shallow: true }); if (typeof r?.exists === 'boolean') out[p] = r.exists; } catch { /* unknown */ } }));
  return out;
}
/** A copy, a move or a delete with its progress (each file, all of them, cancel) and the name-taken question. */
export async function fileJob(op: 'copy' | 'move' | 'delete', vs: { path: string; name: string }[], done: () => void): Promise<void> {
  const api = jobsApi(); if (!api) return;
  const dest = op === 'delete' ? undefined : await pickDir(); if (op !== 'delete' && !dest) return;
  const id = nid(); const n = localDigits(vs.length);
  const sh = openSheet(op === 'delete' ? t('filesDeleting', { n }) : op === 'move' ? t('filesMoving', { n }) : t('filesCopying', { n }), t('close'));
  const name = h('p', { class: 'src', dir: 'auto' }, '…'); const bar = h('progress', { class: 'vl-progress', max: 1, value: 0 }) as HTMLProgressElement; const files = h('small', { class: 'src' });
  const ask = h('div', { class: 'vl-ask' });
  sh.body.append(name, bar, files, ask); sh.actions.append(h('button', { type: 'button', class: 'btn tonal danger', onclick: () => void api.cancel({ id }) }, icon('close'), t('cancel')));
  const sub = await api.listen(async (e) => {
    if (e.id !== id) return;
    if (e.status === 'progress') { name.textContent = e.name ?? ''; bar.value = e.total ? (e.done ?? 0) / e.total : 0; files.textContent = e.ofFiles ? `${localDigits(e.files ?? 0)} / ${localDigits(e.ofFiles)}` : ''; return; }
    if (e.status === 'conflict') {
      let all = false; const sw = h('input', { type: 'checkbox', role: 'switch', onchange: (x: Event) => { all = (x.target as HTMLInputElement).checked; } });
      const answer = (a: string) => { ask.replaceChildren(); void api.answer({ id, answer: all ? `${a}All` : a }); };
      ask.replaceChildren(h('p', { dir: 'auto' }, t('vlNameTaken', { name: L.baseOf(e.to ?? '') })), h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => answer('skip') }, t('vlSkip')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => answer('keep') }, t('vlKeepBoth')), h('button', { type: 'button', class: 'btn tonal small danger', onclick: () => answer('replace') }, t('vlReplace'))), h('label', { class: 'row switch-row' }, h('span', null, t('vlForAll')), sw));
      return;
    }
    sub.remove(); sh.close();
    const failed = e.failed ?? [];
    if (e.status === 'done' || e.status === 'cancelled') {
      // (Which files the job did is read from what it tells — where each arrived, what a move left behind —: `failed`
      // holds «name: why» lines, and a skipped or cancelled file is in neither.)
      const paths = vs.map((v) => v.path);
      if (op === 'move' && dest) memoriesMoved(L.jobMoved(paths, e, dest));
      let gone = 0;
      if (op === 'delete') {
        // (Each file looked at before its memory goes, unless the job ended whole and clean.)
        const sure = e.status === 'done' && !failed.length ? paths : await stillThere(paths).then((there) => paths.filter((p) => there[p] === false));
        memoryGone(sure); gone = sure.length;
      }
      const msg = failed.length ? t('filesSomeFailed', { n: localDigits(failed.length), why: '' }) : op === 'delete' ? (e.status === 'cancelled' ? t('vlJobCancelled', { n: localDigits(gone) }) : t('filesDeleted', { n: localDigits(gone) })) : e.status === 'cancelled' ? t('vlJobStopped') : t('vlJobDone');
      toast(msg, failed.length ? 'error' : 'info');
    } else toast(e.message || t('filesFailed'), 'error');
    changedNow(); done();
  });
  try { await api.job({ id, op, paths: vs.map((v) => v.path), dest: dest ?? undefined, conflict: 'ask' }); } catch (err) { sub.remove(); sh.close(); toast(String((err as Error).message ?? err), 'error'); }
}
export function deleteSheet(vs: { path: string; name: string }[], done: () => void): void {
  const sh = openSheet(t('delete'), t('cancel'));
  sh.body.append(h('p', null, t('filesDeleteAsk', { n: localDigits(vs.length) })), h('p', { class: 'hint', dir: 'auto' }, vs.slice(0, 5).map((v) => v.name).join(' · ') + (vs.length > 5 ? ' …' : '')), h('p', { class: 'hint' }, t('filesDeleteForeverHint')));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary danger', onclick: () => { sh.close(); void fileJob('delete', vs, done); } }, icon('trash'), t('filesDeleteForever')));
}
export function renameSheet(v: { path: string; name: string }, done: () => void): void {
  const ext = L.extOf(v.name); const sh = openSheet(t('rename'), t('cancel'));
  const input = h('input', { type: 'text', dir: 'auto', value: ext ? v.name.slice(0, -(ext.length + 1)) : v.name }) as HTMLInputElement;
  const go = async () => {
    const stem = input.value.trim(); if (!stem || /[\\/]/.test(stem)) { input.focus(); return; } const to = ext ? `${stem}.${ext}` : stem; if (to === v.name) { sh.close(); return; }
    try { const fx = plug()?.filesRename ? plug()! : desk()!; const r = await fx.filesRename!({ path: v.path, name: to }); if (r && r.ok === false) throw new Error(t('filesFailed')); memoryMoved(v.path, r?.path || `${L.dirOf(v.path)}/${to}`); sh.close(); changedNow(); done(); }
    catch (e) { toast(String((e as Error).message ?? e), 'error'); }
  };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') void go(); });
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('vlNewName')), input), ...(ext ? [h('small', { class: 'src', dir: 'ltr' }, `.${ext}`)] : []));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => void go() }, icon('check'), t('rename'))); setTimeout(() => input.select(), 60);
}
async function share(vs: { path: string; name: string }[]): Promise<void> {
  const p = plug(); try { if (vs.length > 1 && p?.shareFiles) await p.shareFiles({ paths: vs.map((v) => v.path) }); else await p?.shareFile?.({ path: vs[0].path, title: vs[0].name }); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
}
/** (LIB-37) Into the Files add-on's private vault, from the library. */
async function toVault(paths: string[], done: () => void): Promise<void> {
  const m = await import('./filesMore'); if (!m.canVault()) { toast(t('vaultUnavailable'), 'error'); return; }
  m.vaultSheet(true, paths, (_id, label, cancel) => { const el = h('div', { class: 'vl-job' }, h('span', { class: 'grow', dir: 'auto' }, label), iconButton('close', t('cancel'), cancel)); document.querySelector('.videos-view .vlib')?.prepend(el); return el; }, () => { memoryGone(paths.filter((p) => !p.endsWith('.kurokawa'))); changedNow(); done(); toast(t('vlVaultDone')); });
}

/* ---------- Mark as (LIB-26) ---------- */
export function markSheet(vs: { path: string; duration: number; size?: number }[], done: () => void): void {
  const sh = openSheet(t('vlMarkAs'), t('close'));
  const row = (ic: string, label: string, hint: string, how: 'new' | 'last' | 'finished' | 'none') => h('button', { type: 'button', class: 'dest-row', onclick: () => { let m = readMem(); for (const v of vs) m = L.markAs(m, v, how); writeMem(m); sh.close(); done(); } }, icon(ic), h('span', { class: 'grow' }, label, h('small', { class: 'src' }, hint)));
  sh.body.append(h('div', { class: 'dest-list' }, row('star', t('vlMarkNew'), t('vlMarkNewHint'), 'new'), row('history', t('vlMarkLast'), t('vlMarkLastHint'), 'last'), row('check', t('vlMarkFinished'), t('vlMarkFinishedHint'), 'finished'), row('circle', t('vlMarkNone'), t('vlMarkNoneHint'), 'none')));
}

/* ---------- facts: one file's streams (LIB-32), a selection's sum ---------- */
export async function mediaInfoSheet(path: string, name: string, size = 0, onClose?: () => void): Promise<void> {
  const sh = openSheet(name, t('close'), { onClose }); sh.el.classList.add('vl-info'); const box = h('div', { class: 'vl-info-body' }, h('div', { class: 'center' }, h('div', { class: 'spinner' }))); sh.body.append(box);
  const r = await probe(path, true);
  const labels = { general: t('vlInfoGeneral'), video: t('vlInfoVideo'), audio: t('vlInfoAudio'), subtitle: t('vlInfoSubtitle'), other: t('vlInfoOther') };
  const kv = (rows: [string, string | undefined | false][]) => h('dl', { class: 'kv' }, ...rows.filter((x): x is [string, string] => !!x[1]).flatMap(([k, v]) => [h('dt', null, k), h('dd', { dir: 'auto' }, v)]));
  const kbps = (b?: number) => (b ? `${localDigits(Math.round(b / 1000))} kb/s` : undefined);
  const general = kv([[t('videosPath'), path], [t('vlInfoContainer'), r?.container], [t('size'), size ? formatBytes(size) : undefined], [t('duration'), r?.duration ? dur(r.duration * 1000) : undefined], [t('vlInfoBitrate'), kbps(r?.bitrate)]]);
  if (!r) { box.replaceChildren(h('h4', null, labels.general), general, h('p', { class: 'hint' }, t('vlInfoNone'))); return; }
  const n: Record<string, number> = {};
  box.replaceChildren(h('h4', null, labels.general), general, ...r.streams.flatMap((s) => { n[s.type] = (n[s.type] ?? 0) + 1; return [h('h4', null, `${labels[s.type]} ${localDigits(n[s.type])}`), kv([[t('vlInfoCodec'), s.type === 'subtitle' ? L.subName(s.codec) : s.codec], [t('resolution'), s.width ? `${localDigits(s.width)}×${localDigits(s.height ?? 0)}` : undefined], [t('vlInfoFps'), s.fps ? localDigits(String(Math.round(s.fps * 1000) / 1000)) : undefined], [t('vlInfoChannels'), s.channels ? localDigits(s.channels) : undefined], [t('vlInfoRate'), s.rate ? `${localDigits(s.rate)} Hz` : undefined], [t('vlInfoBitrate'), kbps(s.bitrate)], [t('vlInfoLang'), s.lang], [t('vlInfoTitle'), s.title], [t('vlInfoDefault'), s.isDefault ? t('yes') : undefined]])]; }));
  const text = () => L.probeText(name, path, size, r, labels, { bytes: formatBytes, time: (s) => dur(s * 1000) });
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { void navigator.clipboard?.writeText(text()); toast(t('copied')); } }, icon('copy'), t('copy')),
    ...(typeof navigator.share === 'function' ? [h('button', { type: 'button', class: 'btn tonal', onclick: () => void navigator.share({ title: name, text: text() }).catch(() => undefined) }, icon('share'), t('share'))] : []));
}
function summarySheet(vs: Vid[], path?: string): void {
  const s = L.total(vs); const sh = openSheet(path ? L.baseOf(path) : t('vlSelectionInfo', { n: localDigits(vs.length) }), t('close'));
  sh.body.append(h('dl', { class: 'kv' }, ...([[t('vlItems'), localDigits(s.count)], [t('size'), formatBytes(s.size)], [t('duration'), s.length ? dur(s.length) : '—'], ...(path ? [[t('videosPath'), path]] : [])] as [string, string][]).flatMap(([k, v]) => [h('dt', null, k), h('dd', { dir: 'auto' }, v)])));
}

/* ---------- the view options (LIB-13/14/16/30/34) ---------- */
const sw = (label: string, on: boolean, set: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => set((e.target as HTMLInputElement).checked) }));
const seg = <T extends string | number>(label: string, opts: [T, string][], v: T, set: (x: T) => void) => { const box = h('div', { class: 'chips vl-seg', role: 'radiogroup', 'aria-label': label }); const draw = (cur: T) => box.replaceChildren(...opts.map(([k, l]) => h('button', { type: 'button', class: 'chip' + (k === cur ? ' on' : ''), role: 'radio', 'aria-checked': String(k === cur), onclick: () => { set(k); draw(k); } }, l))); draw(v); return h('div', { class: 'vl-opt' }, h('span', { class: 'vl-opt-label' }, label), box); };
export function viewSheet(changed: () => void): void {
  let pr = L.libPrefs(); const set = (o: Partial<LibPrefs>) => { pr = L.setLibPrefs(o); changed(); };
  const sh = openSheet(t('vlViewOptions'), t('close')); sh.el.classList.add('vl-opts');
  const dirBtn = (asc: boolean, setAsc: (v: boolean) => void) => { const b = h('button', { type: 'button', class: 'btn tonal small vl-dir', 'aria-pressed': String(asc) }) as HTMLButtonElement; const paint = (a: boolean) => b.replaceChildren(icon(a ? 'arrowUp' : 'arrowDown'), h('span', null, a ? t('vlAscending') : t('vlDescending'))); paint(asc); b.onclick = () => { asc = !asc; setAsc(asc); paint(asc); }; return b; };
  const cols = (n: number) => [1, 2, 3, 4, 5, 6].map((k) => [k, localDigits(k)] as [number, string]).filter(([k]) => k <= n);
  sh.body.append(
    h('h4', null, t('vlLayout')), seg<LibPrefs['view']>(t('vlViewMode'), [['albums', t('vlViewAlbums')], ['tree', t('vlViewTree')], ['all', t('vlViewAll')]], pr.view, (v) => set({ view: v })),
    seg<LibPrefs['layout']>(t('vlLayout'), [['list', t('vlList')], ['grid', t('vlGrid')]], pr.layout, (v) => set({ layout: v })),
    seg(t('vlColsPortrait'), cols(4), pr.colsPortrait, (v) => set({ colsPortrait: v })), seg(t('vlColsLandscape'), cols(6), pr.colsLandscape, (v) => set({ colsLandscape: v })),
    h('h4', null, t('vlSortFolders')), seg<L.FSort>(t('sortBy'), [['date', t('sortNewest')], ['name', t('sortName')], ['size', t('sortSize')], ['count', t('vlSortCount')], ['length', t('videosSortLength')]], pr.folderSort, (v) => set({ folderSort: v })), h('div', { class: 'row' }, dirBtn(pr.folderAsc, (a) => set({ folderAsc: a }))),
    h('h4', null, t('vlSortVideos')), seg<L.VSort>(t('sortBy'), [['date', t('sortNewest')], ['name', t('sortName')], ['size', t('sortSize')], ['length', t('videosSortLength')]], pr.videoSort, (v) => set({ videoSort: v })), h('div', { class: 'row' }, dirBtn(pr.videoAsc, (a) => set({ videoAsc: a }))),
    h('h4', null, t('vlFieldsVideos')),
    ...([['thumb', t('vlFThumb')], ['length', t('duration')], ['progress', t('vlFProgress')], ['res', t('resolution')], ['fps', t('vlFFps')], ['subs', t('vlFSubs')], ['ext', t('vlFExt')], ['size', t('size')], ['date', t('vlFDate')]] as [keyof L.FieldsV, string][]).map(([k, l]) => sw(l, pr.fieldsV[k], (v) => set({ fieldsV: { ...pr.fieldsV, [k]: v } }))),
    h('h4', null, t('vlFieldsFolders')),
    ...([['count', t('vlFCount')], ['length', t('vlFTotalLength')], ['size', t('vlFTotalSize')], ['date', t('vlFDate')], ['path', t('videosPath')]] as [keyof L.FieldsF, string][]).map(([k, l]) => sw(l, pr.fieldsF[k], (v) => set({ fieldsF: { ...pr.fieldsF, [k]: v } }))),
    h('h4', null, t('vlMoreOptions')), sw(t('vlFullNames'), pr.fullNames, (v) => set({ fullNames: v }), t('vlFullNamesHint')), sw(t('vlFlatten'), pr.flatten, (v) => set({ flatten: v }), t('vlFlattenHint')), sw(t('vlTreePath'), pr.treePath, (v) => set({ treePath: v })));
}

/* ---------- played lately (LIB-20/21/22) ---------- */
export async function recentView(out: HTMLElement, offs: (() => void)[]): Promise<void> {
  const pr = L.libPrefs();
  if (!pr.history) { out.append(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('history')), h('p', null, t('vlHistoryOff')), sw(t('vlHistoryOn'), false, (v) => { L.setLibPrefs({ history: v }); out.replaceChildren(); void recentView(out, offs); }))); return; }
  let all = Object.entries(readMem()).sort((a, b) => b[1].at - a[1].at);
  const list = h('div', { class: 'videos-list' }); const picks: L.Picks = { sel: new Set(), anchor: '' }; const sel = picks.sel; let selOn = false;
  const nameOf = (k: string) => { try { return decodeURIComponent(k.split(/[\\/]/).pop()?.split('?')[0] ?? k); } catch { return k; } };
  const isLocal = (k: string) => k.startsWith('/') || /^[A-Za-z]:[\\/]/.test(k); const canPlay = (k: string) => isLocal(k) || /^https?:/.test(k);
  const bar = h('div', { class: 'vl-selbar', hidden: true });
  // (A folder's videos as the queue: the library's, else the folder listed.)
  const queueFor = async (k: string): Promise<{ path: string; name: string }[]> => {
    const d = L.dirOf(k); const lib = cache ?? (plug()?.mediaVideos ? await library().catch(() => [] as Vid[]) : []);
    let vs: { path: string; name: string; mtime?: number }[] = lib.filter((v) => L.dirKey(v) === d);
    if (!vs.some((v) => v.path === k)) { const ls = lister(); const es = ls ? await ls(d).catch(() => null) : null; vs = (es ?? []).filter((e) => !e.dir && L.VIDEO_RE.test(e.name)).map((e) => ({ path: e.path, name: e.name, mtime: e.mtime })); }
    if (!vs.some((v) => v.path === k)) return [{ path: k, name: nameOf(k) }];
    return L.sortVids(vs.map((v) => ({ id: 0, folder: '', duration: 0, size: 0, width: 0, height: 0, mtime: v.mtime ?? 0, ...v }) as Vid), pr.videoSort, pr.videoAsc);
  };
  const play = async (k: string) => {
    if (isLocal(k)) { const q = await queueFor(k); await playList(q, Math.max(0, q.findIndex((x) => x.path === k))); return; }
    if (/^https?:/.test(k)) { const { openPlayer } = await import('./player'); await openPlayer(k, nameOf(k)); }
  };
  // (A row's picture asked for by the file's real time and size — the library's, then what the look below found —, so
  // another file saved later under the same path is not shown the first one's picture.)
  const known = new Map<string, { mtime: number; size: number }>((cache ?? []).map((v) => [v.path, { mtime: v.mtime, size: v.size }]));
  const forget = (keys: string[]) => { const m = readMem(); for (const k of keys) delete m[k]; writeMem(m); all = all.filter(([k]) => !keys.includes(k)); };
  const draw = () => {
    list.replaceChildren(...(all.length ? all.map(([k, m]) => {
      const f = m.watched ? 1 : m.duration ? Math.min(1, m.pos / m.duration) : 0; const local = isLocal(k);
      const tb = local ? thumb({ id: 0, path: k, mtime: known.get(k)?.mtime ?? 0, size: known.get(k)?.size ?? 0, name: nameOf(k) }) : h('span', { class: 'video-thumb' }, icon('cloud'));
      if (f > 0) tb.append(h('i', { class: 'video-prog', style: { width: `${f * 100}%` } }));
      const tap = (e: Event) => { const by = L.clickPick(e as MouseEvent) ?? (selOn ? 'one' : null); if (by) choose(k, by); else if (canPlay(k)) void play(k); };
      tb.addEventListener('click', tap);
      const row = h('div', { class: 'video-row' + (m.watched ? ' seen' : '') + (sel.has(k) ? ' sel' : ''), 'data-path': k }, tb,
        h('button', { type: 'button', class: 'grow plain', disabled: !canPlay(k), onclick: tap }, h('b', { dir: 'auto' }, nameOf(k)), h('small', { class: 'src' }, [m.watched ? t('videosWatched') : m.pos ? t('videosLeftAt', { t: dur(m.pos * 1000) }) : '', local ? L.baseOf(L.dirOf(k)) : '', new Date(m.at).toLocaleDateString()].filter(Boolean).join(' · '))),
        iconButton('close', t('videosForget'), () => {
          // (undo-redo) Undo: the video's memory and its place in the list, as they were.
          const at = all.findIndex((x) => x[0] === k); const item = all[at]; const kept = readMem()[k];
          const go = () => { forget([k]); draw(); }; go();
          offerUndo(t('videoForgotten', { name: nameOf(k) }), () => { const mm = readMem(); mm[k] = kept; writeMem(mm); if (!all.some((x) => x[0] === k)) all.splice(Math.min(at, all.length), 0, item); draw(); }, go);
        }));
      onLongPress(row, (e) => choose(k, rightClick(e) ? 'one' : 'run'));
      return row;
    }) : [emptyPlace('history', t('videosRecent'), t('videosNoRecent'), ['folder', t(nativePlatform() === 'android' ? 'videosPhone' : 'videosFiles'), () => navigate('/videos?tab=phone')])]));
  };
  const choose = (k: string, by: L.PickBy) => { L.pick(picks, all.map(([x]) => x), k, by); selOn = sel.size > 0; paint(); };
  const leave = () => { sel.clear(); selOn = false; paint(); };
  const paint = () => {
    list.querySelectorAll<HTMLElement>('.video-row').forEach((r) => r.classList.toggle('sel', sel.has(r.dataset.path!))); list.classList.toggle('vl-selecting', selOn); bar.hidden = !selOn; if (!selOn) return;
    const b = (ic: string, label: string, run: () => void) => h('button', { type: 'button', class: 'vl-selbtn', title: label, 'aria-label': label, onclick: run }, icon(ic), h('span', null, label));
    const pl = all.filter(([k]) => sel.has(k) && canPlay(k)).map(([k, m]): PlItem => ({ ...(isLocal(k) ? { path: k } : { url: k }), name: nameOf(k), duration: m.duration, added: Date.now() }));
    bar.replaceChildren(h('span', { class: 'vl-selcount' }, t('vlSelected', { n: localDigits(sel.size), of: localDigits(all.length) })),
      ...(pl.length ? [b('list', t('plAddTo'), () => addToPlaylist(pl, leave))] : []), b('close', t('vlRemoveFromRecent'), () => removeSheet()), b('grid', t('vlSelectAll'), () => { for (const [k] of all) sel.add(k); paint(); }), b('swap', t('vlInvert'), () => { for (const [k] of all) if (sel.has(k)) sel.delete(k); else sel.add(k); if (!sel.size) selOn = false; paint(); }), b('back', t('close'), leave));
  };
  // (LIB-22) Several taken out of Recent at once, the files themselves too when asked.
  const removeSheet = () => {
    const keys = [...sel]; const sh = openSheet(t('vlRemoveFromRecent'), t('cancel')); let alsoFiles = false;
    sh.body.append(h('p', null, t('vlRemoveAsk', { n: localDigits(keys.length) })), ...(canJobs() && keys.some(isLocal) ? [sw(t('vlAlsoDelete'), false, (v) => { alsoFiles = v; }, t('vlAlsoDeleteHint'))] : []));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary danger', onclick: () => { sh.close(); forget(keys); leave(); draw(); if (alsoFiles) void fileJob('delete', keys.filter(isLocal).map((k) => ({ path: k, name: nameOf(k) })), draw); } }, icon('close'), t('vlRemove')));
  };
  // (LIB-22) The folders played lately: one tap carries on there.
  const folders = [...new Set(all.filter(([k]) => isLocal(k)).map(([k]) => L.dirOf(k)))].slice(0, 6);
  const shelf = folders.length > 1 ? h('div', { class: 'chips vl-recent-folders', 'aria-label': t('vlRecentFolders') }, ...folders.map((d) => h('button', { type: 'button', class: 'chip', onclick: () => { const k = all.find(([x]) => L.dirOf(x) === d)![0]; void play(k); } }, icon('folder'), h('span', { dir: 'auto' }, L.baseOf(d))))) : null;
  draw();
  out.append(...(shelf ? [h('h4', { class: 'vl-h' }, t('vlRecentFolders')), shelf] : []), list, bar, ...(all.length ? [h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small danger', onclick: () => { if (!confirm(t('videosClearAsk'))) return; const was = readMem(); writeMem({}); all = []; draw(); offerUndo(t('vlCleared'), () => { writeMem(was); all = Object.entries(was).sort((a, b) => b[1].at - a[1].at); draw(); }, () => { writeMem({}); all = []; draw(); }); } }, icon('trash'), t('videosClear')))] : []));
  offs.push(onBack(() => { if (!out.isConnected || !selOn) return false; leave(); return true; }, 'selection', 'recent selection'));
  // (LIB-20) Files deleted since: hidden from Recent — let go of when «Remove deleted files» is on.
  // A file is only let go of when its storage is there and readable and the app may see videos: an ejected memory
  // card, a USB drive out or access taken away make files look gone too — those rows are hidden for this visit only.
  const p = plug(); const stat = (p as unknown as { filesStat?(o: { path: string; shallow?: boolean }): Promise<{ exists: boolean; mtime?: number; size?: number }> } | null)?.filesStat;
  if (stat && p) {
    const gone: string[] = []; const locals = all.filter(([k]) => isLocal(k)).map(([k]) => k); let fresh = false;
    for (let i = 0; i < locals.length; i += 8) {
      const part = await Promise.all(locals.slice(i, i + 8).map(async (k) => ({ k, r: await stat.call(p, { path: k, shallow: true }).catch(() => null) })));
      for (const x of part) { if (x.r && x.r.exists === false) gone.push(x.k); else if (x.r?.exists && !known.has(x.k) && (x.r.mtime || x.r.size)) { known.set(x.k, { mtime: x.r.mtime ?? 0, size: x.r.size ?? 0 }); fresh = true; } }
      if (!out.isConnected) return;
    }
    // (Gone from there may be moved: the library, read, finds those again before any is let go of, and they show where they are now.)
    if (gone.length) { await library().catch(() => null); await followed; if (!out.isConnected) return; for (const v of cache ?? []) known.set(v.path, { mtime: v.mtime, size: v.size }); all = Object.entries(readMem()).sort((a, b) => b[1].at - a[1].at); }
    if (gone.length && pr.dropDeleted) {
      const acc = p.mediaAccess ? await p.mediaAccess({}).catch(() => null) : { granted: true };
      const roots = acc?.granted && !acc.partial ? ((await p.filesRoots?.().catch(() => null))?.roots ?? []) as { path: string; readable?: boolean }[] : [];
      memoryGone(gone.filter((k) => roots.some((r) => r.readable !== false && L.under(k, r.path))));
    }
    if (gone.length || fresh) { all = all.filter(([k]) => !gone.includes(k)); draw(); }
  }
}

