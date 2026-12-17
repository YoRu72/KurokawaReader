// Videos (the Player add-on's library — another player's): the phone's videos by folder (Android's media index, with
// its thumbnails), each with how far it was watched; the ones played lately, to carry on; and media servers —
// a media server (signed in, its libraries browsed, played straight from it) and WebDAV (a NAS, a cloud folder) — whose
// videos play in the app's player like any other. A video file can also be opened from anywhere.
import { h, icon, iconButton, toast, openSheet, pickButton, onLongPress, debounce } from '../ui/dom';
import { offerUndo } from '../ui/undo';
import { pk } from '../library/profiles';
import { skeletonRows } from '../ui/cards';
import { t, formatBytes, localDigits } from '../i18n';
import { navigate, up, back } from '../router';
import { onBack } from '../ui/backstack';
import { ktPlugin, nativePlatform, openExternal } from '../native';
import { getSettings, updateSettings } from '../settings';
import { request } from '../http';
import { fold } from '../util/arNorm';
import type { Route } from '../router';

type Vid = { id: number; path: string; name: string; folder: string; duration: number; size: number; width: number; height: number; mtime: number };
type Plug = { mediaAccess?(o: { ask?: boolean }): Promise<{ granted: boolean; partial?: boolean }>; mediaVideos?(): Promise<{ videos: Vid[] }>; videoThumb?(o: { id: number; path?: string; mtime?: number; size?: number }): Promise<{ url: string }>; localUrl?(o: { path: string }): Promise<{ url: string }>; proxyUrl?(o: { url: string; headers?: Record<string, string> }): Promise<{ url: string }> };
const plug = () => ktPlugin() as unknown as Plug | null;
type Server = NonNullable<ReturnType<typeof getSettings>['mediaServers']>[number];
type Mem = { pos: number; duration: number; watched?: boolean; at: number };
const memory = (): Record<string, Mem> => { try { return JSON.parse(localStorage.getItem(pk('kt.player.memory')) ?? '{}') as Record<string, Mem>; } catch { return {}; } };
const dur = (ms: number) => { const s = Math.round(ms / 1000); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`); };
const resName = (w: number, hgt: number) => { const p = Math.min(w, hgt); return p >= 2000 ? '4K' : p >= 1400 ? '1440p' : p >= 1000 ? '1080p' : p >= 700 ? '720p' : p >= 450 ? '480p' : p ? `${p}p` : ''; };
const VIDEO_RE = /\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mts|wmv|flv|3gp|mpg|mpeg|ogv)$/i;

let cache: Vid[] | null = null;

export function videosView(route: Extract<Route, { name: 'videos' }>): HTMLElement & { dispose?: () => void } {
  const tab = route.tab ?? (localStorage.getItem('kt.videos.tab') || 'phone');
  const body = h('div', { class: 'body videos-body' });
  // (A file chosen: on a phone or a computer by the app's own picker — a path mpv opens —; a web view's object URL is
  // for the browser build only: mpv cannot read it.)
  const openFile = async () => {
    if (nativePlatform() === 'web') { fileIn.click(); return; }
    const { pickFiles } = await import('../archives'); const [f] = await pickFiles(false).catch(() => [] as string[]); if (!f) return;
    const u = await urlOf(f); if (!u) { toast(t('playerCantPlay'), 'error'); return; } await play(u, f.split(/[\\/]/).pop() ?? f, { localPath: f });
  };
  const fileIn = h('input', { type: 'file', accept: 'video/*,.mkv,.ts,.m2ts,.mts', hidden: true, onchange: () => { const f = fileIn.files?.[0]; if (f) void play(URL.createObjectURL(f), f.name); } }) as HTMLInputElement;
  const root = h('div', { class: 'view videos-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('navVideos'))), h('div', { class: 'topbar-actions' }, iconButton('upload', t('videosOpenFile'), () => void openFile()))), fileIn, body) as HTMLElement & { dispose?: () => void };
  const TABS: [string, string, string][] = [['phone', nativePlatform() === 'android' ? t('videosPhone') : t('videosFiles'), 'folder'], ['recent', t('videosRecent'), 'history'], ['servers', t('videosServers'), 'cloud'], ...(getSettings().addons.includes('video') ? [['followed', t('videosFollowed'), 'bell'] as [string, string, string]] : [])];
  const chips = h('div', { class: 'chips filter-chips' }, ...TABS.map(([k, label, ic]) => h('button', { type: 'button', class: 'chip' + (tab === k ? ' on' : ''), onclick: () => { try { localStorage.setItem('kt.videos.tab', k); } catch { /* */ } navigate(`/videos?tab=${k}`, true); } }, icon(ic), label)));
  body.append(chips);
  const content = h('div', { class: 'videos-content' }); body.append(content); const offs: (() => void)[] = [];
  if (tab === 'recent') recent(content); else if (tab === 'followed') void followed(content); else if (tab === 'servers') { if (route.srv) void browse(content, route.srv, route.p); else servers(content); } else void phone(content, route.folder, offs);
  // Back inside a folder (the phone's, a server's): up one level, as the arrow beside its name does — the tab is
  // left only from its top. (A kept view, out of the page, answers nothing.)
  const unBack = onBack(() => { if (!root.isConnected) return false; if (tab === 'phone' && route.folder !== undefined) { upFolder(); return true; } if (tab === 'servers' && route.srv) { upServer(); return true; } return false; }, 'drill', 'videos folder');
  root.dispose = () => { unBack(); offs.forEach((f) => f()); };
  return root;
}

/** Up from a phone folder to the folders; up from a server's folder to the one above it (or the servers). */
const upFolder = () => up('/videos?tab=phone');
const upServer = () => back('/videos?tab=servers');

/* ---------- playing ---------- */
async function play(url: string, name: string, o: import('./player').PlayOpts = {}): Promise<void> {
  const { openPlayer } = await import('./player'); await openPlayer(url, name, o);
}
async function urlOf(path: string): Promise<string | null> { const { localFileUrl } = await import('../player/files'); return localFileUrl(path); }
async function playLocal(list: Vid[], i: number): Promise<void> {
  const v = list[i]; const url = await urlOf(v.path); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  // (The folder as the playlist: the videos around this one, so next and previous go through it.)
  const near = list.slice(Math.max(0, i - 50), i + 50);
  const playlist = (await Promise.all(near.map(async (x) => ({ url: (await urlOf(x.path)) ?? '', name: x.name, localPath: x.path })))).filter((x) => x.url);
  await play(url, v.name, { localPath: v.path, playlist });
}

/* ---------- the phone's videos ---------- */
async function phone(out: HTMLElement, folder?: string, offs: (() => void)[] = []): Promise<void> {
  const p = plug();
  if (!p?.mediaVideos) { out.append(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('playCircle')), h('p', null, t('videosNoIndex')), h('button', { type: 'button', class: 'btn primary', onclick: () => (document.querySelector('.videos-view input[type=file]') as HTMLInputElement)?.click() }, icon('upload'), t('videosOpenFile')))); return; }
  const acc: { granted: boolean; partial?: boolean } = await p.mediaAccess?.({}).catch(() => ({ granted: false })) ?? { granted: false };
  if (!acc.granted && !acc.partial) {
    const ask = h('button', { type: 'button', class: 'btn primary', onclick: async () => { await p.mediaAccess?.({ ask: true }); for (let k = 0; k < 60; k++) { await new Promise((r) => setTimeout(r, 1000)); const a = await p.mediaAccess?.({}).catch(() => null); if (a?.granted || a?.partial) { cache = null; out.replaceChildren(); void phone(out, folder, offs); return; } } } }, icon('key'), t('videosAllow'));
    out.append(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('playCircle')), h('p', null, t('videosAllowWhy')), ask)); return;
  }
  out.append(skeletonRows(6));
  try { cache ??= (await p.mediaVideos()).videos; } catch (e) { out.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); return; }
  const all = cache;
  const partialNote = acc.partial ? h('p', { class: 'hint' }, t('videosPartial'), ' ', h('button', { type: 'button', class: 'btn text small', onclick: () => void p.mediaAccess?.({ ask: true }) }, t('videosAllowMore'))) : null;
  const search = h('input', { type: 'search', class: 'settings-search', placeholder: t('videosSearch') }) as HTMLInputElement;
  const sortKey = (localStorage.getItem('kt.videos.sort') ?? 'date') as 'date' | 'name' | 'size' | 'length';
  let sort = sortKey;
  const sortBtn = pickButton(t('sortBy'), [['date', t('sortNewest')], ['name', t('sortName')], ['size', t('sortSize')], ['length', t('videosSortLength')]], sort, (v) => { sort = v; try { localStorage.setItem('kt.videos.sort', v); } catch { /* */ } draw(); }, t('close'));
  const list = h('div', { class: 'videos-list' });
  const sorted = (vs: Vid[]) => [...vs].sort((a, b) => (sort === 'name' ? a.name.localeCompare(b.name, undefined, { numeric: true }) : sort === 'size' ? b.size - a.size : sort === 'length' ? b.duration - a.duration : b.mtime - a.mtime));
  // (A long list drawn a slice at a time: the first screenfuls at once, the next as the list is scrolled toward them —
  // a folder of a thousand videos opens as fast as one of twenty.)
  let moreIo: IntersectionObserver | null = null; offs.push(() => moreIo?.disconnect());
  const fill = (vs: Vid[], cap = vs.length) => {
    moreIo?.disconnect(); moreIo = null; const end = Math.min(vs.length, cap); let n = Math.min(end, 120);
    list.replaceChildren(...vs.slice(0, n).map((v) => videoRow(v, vs)));
    if (n >= end || typeof IntersectionObserver !== 'function') { if (n < end) list.append(...vs.slice(n, end).map((v) => videoRow(v, vs))); return; }
    const more = h('div', { class: 'videos-more', 'aria-hidden': 'true' }); list.append(more);
    moreIo = new IntersectionObserver((es) => { if (!es.some((x) => x.isIntersecting)) return; const m = Math.min(end, n + 100); more.before(...vs.slice(n, m).map((v) => videoRow(v, vs))); n = m; if (n >= end) { moreIo?.disconnect(); moreIo = null; more.remove(); return; } moreIo?.unobserve(more); moreIo?.observe(more); }, { rootMargin: '1500px 0px' });
    moreIo.observe(more);
  };
  const draw = () => {
    const q = fold(search.value);
    if (q) { const hits = sorted(all.filter((v) => fold(v.name).includes(q))); if (hits.length) fill(hits, 300); else { moreIo?.disconnect(); list.replaceChildren(h('p', { class: 'empty small' }, t('noResults'))); } return; }
    if (folder !== undefined) { const vs = sorted(all.filter((v) => v.folder === folder)); fill(vs); return; }
    moreIo?.disconnect(); moreIo = null;
    // Folders, the newest first; each with its count, its size, and its newest video's picture.
    const by = new Map<string, Vid[]>(); for (const v of all) { const k = v.folder || '—'; (by.get(k) ?? by.set(k, []).get(k)!).push(v); }
    const folders = [...by.entries()].sort((a, b) => (sort === 'name' ? a[0].localeCompare(b[0]) : sort === 'size' ? b[1].reduce((s, v) => s + v.size, 0) - a[1].reduce((s, v) => s + v.size, 0) : Math.max(...b[1].map((v) => v.mtime)) - Math.max(...a[1].map((v) => v.mtime))));
    list.replaceChildren(...(folders.length ? folders.map(([name, vs]) => h('button', { type: 'button', class: 'video-folder', onclick: () => navigate(`/videos?tab=phone&folder=${encodeURIComponent(name)}`) }, thumb(vs[0]), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, name), h('small', { class: 'src' }, `${t('videosCount', { n: localDigits(vs.length) })} · ${formatBytes(vs.reduce((s, v) => s + v.size, 0))}`)), icon('chevronRight'))) : [h('p', { class: 'empty small' }, t('videosNone'))]));
  };
  search.addEventListener('input', debounce(() => { if (out.isConnected) draw(); }, 120));
  // (Back with a search typed: the search let go first, the folder stays.)
  offs.push(onBack(() => { if (!out.isConnected || !search.value) return false; search.value = ''; draw(); return true; }, 'search', 'videos search'));
  out.replaceChildren(...(partialNote ? [partialNote] : []),
    ...(folder !== undefined ? [h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), upFolder), h('b', { class: 'grow', dir: 'auto' }, folder))] : []),
    h('div', { class: 'videos-tools' }, search, sortBtn), list);
  draw();
}
/** A video's picture: from Android's media index (kept on disk by the plugin), asked for when its row comes near
 *  the screen, a few at a time; the film icon stays when there is none. Its badges (length, progress) stay on it. */
function thumb(v: Vid): HTMLElement {
  const box = h('span', { class: 'video-thumb' }, icon('film'));
  const p = plug(); if (!p?.videoThumb) return box;
  void import('../ui/thumbs').then((m) => m.lazyThumb(box, `v:${v.id}:${v.mtime}:${v.size}`, async () => (await p.videoThumb!({ id: v.id, path: v.path, mtime: v.mtime, size: v.size })).url || null, (u) => m.placeImg(box, u)));
  return box;
}
function videoRow(v: Vid, list: Vid[]): HTMLElement {
  const m = memory()[v.path]; const f = m?.watched ? 1 : m && m.duration ? Math.min(1, m.pos / m.duration) : 0;
  const tb = thumb(v); tb.append(h('i', { class: 'video-dur' }, dur(v.duration)), ...(f > 0 ? [h('i', { class: 'video-prog', style: { width: `${f * 100}%` } })] : []));
  const row = h('button', { type: 'button', class: 'video-row' + (m?.watched ? ' seen' : ''), onclick: () => void playLocal(list, list.indexOf(v)) }, tb,
    h('span', { class: 'grow' }, h('b', { dir: 'auto' }, v.name), h('small', { class: 'src' }, [resName(v.width, v.height), formatBytes(v.size), m?.watched ? t('videosWatched') : f > 0 ? t('videosLeftAt', { t: dur(m!.pos * 1000) }) : ''].filter(Boolean).join(' · '))));
  onLongPress(row, (ev) => videoMenu(v, list, ev));
  return row;
}
function videoMenu(v: Vid, list: Vid[], at?: Event): void {
  const sh = openSheet(v.name, t('close'), { at });
  const row = (ic: string, label: string, fn: () => void) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label));
  const mem = memory(); const watched = !!mem[v.path]?.watched;
  const setMem = (o: Partial<Mem> | null) => { const all = memory(); if (o === null) delete all[v.path]; else all[v.path] = { ...(all[v.path] ?? { pos: 0, duration: v.duration / 1000 }), ...o, at: Date.now() }; try { localStorage.setItem(pk('kt.player.memory'), JSON.stringify(all)); } catch { /* */ } };
  sh.body.append(h('div', { class: 'dest-list' },
    row('play', t('play'), () => void playLocal(list, list.indexOf(v))),
    ...(mem[v.path]?.pos ? [row('refresh', t('videosFromStart'), () => { setMem({ pos: 0 }); void playLocal(list, list.indexOf(v)); })] : []),
    row(watched ? 'circle' : 'check', watched ? t('videosMarkUnwatched') : t('videosMarkWatched'), () => { setMem(watched ? { watched: false, pos: 0 } : { watched: true }); navigate(location.hash.slice(1), true); }),
    ...(ktPlugin() ? [row('external', t('openWithPlayer'), () => void (ktPlugin() as unknown as { openWith?(o: { path: string; mime: string; title: string }): Promise<void> }).openWith?.({ path: v.path, mime: 'video/*', title: v.name }))] : []),
    row('info', t('details'), () => { const s2 = openSheet(v.name, t('close')); s2.body.append(h('dl', { class: 'kv' }, ...([[t('duration'), dur(v.duration)], [t('resolution'), v.width ? `${localDigits(v.width)}×${localDigits(v.height)}` : '—'], [t('size'), formatBytes(v.size)], [t('videosFolder'), v.folder], [t('videosPath'), v.path]] as [string, string][]).flatMap(([k, x]) => [h('dt', null, k), h('dd', { dir: 'auto' }, x)]))); })));
}

/* ---------- played lately ---------- */
function recent(out: HTMLElement): void {
  const all = Object.entries(memory()).sort((a, b) => b[1].at - a[1].at).slice(0, 200);
  const list = h('div', { class: 'videos-list' });
  const name = (k: string) => decodeURIComponent(k.split(/[\\/]/).pop()?.split('?')[0] ?? k);
  const draw = () => list.replaceChildren(...(all.length ? all.map(([k, m]) => {
    const f = m.watched ? 1 : m.duration ? Math.min(1, m.pos / m.duration) : 0; const local = k.startsWith('/') || /^[A-Za-z]:[\\/]/.test(k); const playable = local || /^https?:/.test(k);
    return h('div', { class: 'video-row' + (m.watched ? ' seen' : '') }, h('span', { class: 'video-thumb' }, icon(local ? 'film' : 'cloud'), f > 0 ? h('i', { class: 'video-prog', style: { width: `${f * 100}%` } }) : null),
      h('button', { type: 'button', class: 'grow plain', disabled: !playable, onclick: async () => { const u = local ? await urlOf(k) : k; if (u) void play(u, name(k), local ? { localPath: k } : {}); } }, h('b', { dir: 'auto' }, name(k)), h('small', { class: 'src' }, [m.watched ? t('videosWatched') : m.pos ? t('videosLeftAt', { t: dur(m.pos * 1000) }) : '', new Date(m.at).toLocaleDateString()].filter(Boolean).join(' · '))),
      iconButton('close', t('videosForget'), () => {
        // (undo-redo) Undo: the video's memory (where it stopped, its marks) and its place in the list, as they were.
        const at = all.findIndex((x) => x[0] === k); const item = all[at]; const kept = memory()[k];
        const forget = () => { const mem = memory(); delete mem[k]; try { localStorage.setItem(pk('kt.player.memory'), JSON.stringify(mem)); } catch { /* */ } const i = all.findIndex((x) => x[0] === k); if (i >= 0) all.splice(i, 1); draw(); };
        forget(); offerUndo(t('videoForgotten', { name: name(k) }), () => { const mem = memory(); mem[k] = kept; try { localStorage.setItem(pk('kt.player.memory'), JSON.stringify(mem)); } catch { /* */ } if (!all.some((x) => x[0] === k)) all.splice(Math.min(at, all.length), 0, item); draw(); }, forget); }));
  }) : [h('p', { class: 'empty small' }, t('videosNoRecent'))]));
  draw();
  out.append(list, ...(all.length ? [h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn text small danger', onclick: () => { if (!confirm(t('videosClearAsk'))) return; localStorage.removeItem(pk('kt.player.memory')); all.length = 0; draw(); } }, icon('trash'), t('videosClear')))] : []));
}

/* ---------- media servers: a media server, WebDAV ---------- */
const servers_ = (): Server[] => getSettings().mediaServers ?? [];
const saveServers = (l: Server[]) => updateSettings({ mediaServers: l });
const DEVICE = (() => { try { let d = localStorage.getItem('kt.deviceId'); if (!d) { d = Math.random().toString(36).slice(2) + Date.now().toString(36); localStorage.setItem('kt.deviceId', d); } return d; } catch { return 'kt'; } })();
const jfAuth = (token?: string) => `MediaBrowser Client="Kurokawa Tools", Device="${nativePlatform()}", DeviceId="${DEVICE}", Version="1"${token ? `, Token="${token}"` : ''}`;
const basic = (s: Server) => `Basic ${btoa(unescape(encodeURIComponent(`${s.user}:${s.pass ?? ''}`)))}`;
const base = (u: string) => u.trim().replace(/\/+$/, '');
let MS: typeof import('../video/mediaServer') | null = null;
const ms = () => import('../video/mediaServer').then((m) => (MS = m));

function servers(out: HTMLElement): void {
  const list = servers_();
  out.append(h('p', { class: 'hint' }, t('serversHint')),
    h('div', { class: 'videos-list' }, ...(list.length ? list.map((s) => { const badge = h('span', { class: 'srv-state' }); const addr = h('small', { class: 'src', dir: 'ltr' }, `${kindName(s)} · ${s.type === 'plex' ? s.url.replace(/^https?:\/\//, '') : s.url}`);
      // (Whether it answers now — and, a media server not at its saved address, the same host's other addresses tried.)
      const show = (st: string) => { badge.className = `srv-state ${st}`; badge.textContent = st === 'online' ? t('serversOnline') : st === 'offline' ? t('serversOffline') : t('checking'); addr.textContent = `${kindName(s)} · ${s.type === 'plex' ? s.url.replace(/^https?:\/\//, '') : s.url}`; };
      show(MS?.healthOf(s.id) ?? 'checking'); void ms().then((m) => m.probe(s, show));
      return h('div', { class: 'video-folder', dataset: { srv: s.id } }, h('span', { class: 'video-thumb' }, icon(s.type === 'webdav' ? 'cloud' : 'tv')),
      h('button', { type: 'button', class: 'grow plain', onclick: () => navigate(`/videos?tab=servers&srv=${s.id}`) }, h('b', { dir: 'auto' }, s.name), h('span', { class: 'srv-line' }, badge, addr)),
      // (Its library read whole, for the titles' pages: src/media/index.ts. WebDAV has no ids to match.)
      s.type === 'webdav' ? null : iconButton('refresh', t('serversSync'), (ev) => void syncNow(s, ev.currentTarget as HTMLButtonElement)),
      iconButton('trash', t('delete'), () => { if (!confirm(t('serversRemoveAsk', { name: s.name }))) return; saveServers(servers_().filter((x) => x.id !== s.id)); void import('../media/index').then((I) => I.forgetIndex(s.id)); navigate('/videos?tab=servers', true); })); }) : [h('p', { class: 'empty small' }, t('serversNone'))])),
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => addServer() }, icon('plus'), t('serversAdd'))));
}
const kindName = (s: Server) => (s.type === 'jellyfin' ? t('serverMedia') : s.type === 'plex' ? 'Plex' : 'WebDAV');
/** The server's library read again (its films, shows and episodes matched to the catalogue's titles), said in a toast. */
async function syncNow(s: Server, btn?: HTMLButtonElement): Promise<void> {
  if (btn) { btn.disabled = true; btn.classList.add('spin'); }
  try { const I = await import('../media/index'); const n = await I.syncServer(s); toast(t('serversSynced', { name: s.name, movies: localDigits(n.movies), shows: localDigits(n.shows), episodes: localDigits(n.episodes) })); }
  catch (e) { toast(`${s.name}: ${(e as { status?: number }).status === 401 ? t('serversSignInAgain') : String((e as Error).message ?? e)}`, 'error'); }
  finally { if (btn) { btn.disabled = false; btn.classList.remove('spin'); } }
}
function addServer(): void {
  const sh = openSheet(t('serversAdd'), t('close'), { onClose: () => plexAbort?.abort() }); let type: Server['type'] = 'jellyfin'; let plexAbort: AbortController | null = null;
  const url = h('input', { type: 'url', dir: 'ltr', placeholder: 'http://192.168.1.10:8096' }) as HTMLInputElement;
  const user = h('input', { type: 'text', dir: 'ltr', autocomplete: 'username', placeholder: t('serversUser') }) as HTMLInputElement;
  const pass = h('input', { type: 'password', dir: 'ltr', autocomplete: 'current-password', placeholder: t('password') }) as HTMLInputElement;
  const name = h('input', { type: 'text', dir: 'auto', placeholder: t('serversName') }) as HTMLInputElement;
  const note = h('p', { class: 'hint' });
  // (Plex: no address nor password here — the account's own sign-in page, then its servers: src/media/plex.ts.)
  const kind = pickButton(t('serversType'), [['jellyfin', t('serverMedia')], ['plex', 'Plex'], ['webdav', 'WebDAV']], type, (v) => { type = v; url.placeholder = v === 'jellyfin' ? 'http://192.168.1.10:8096' : 'https://nas.local/dav/Videos'; note.textContent = v === 'webdav' ? t('serversWebdavNote') : v === 'plex' ? t('plexHint') : '';
    for (const el of [url, user, pass, name]) el.hidden = v === 'plex'; go.hidden = v === 'plex'; plexGo.hidden = v !== 'plex'; picks.replaceChildren(); status.textContent = ''; }, t('close'));
  const status = h('p', { class: 'src', dir: 'auto' }); const picks = h('div', { class: 'videos-list plex-picks' });
  sh.body.append(h('div', { class: 'row' }, h('span', null, t('serversType')), kind), url, user, pass, name, note, status, picks);
  const addPlex = (c: import('../media/plex').PlexCandidate) => {
    const s: Server = { id: Date.now().toString(36), type: 'plex', name: c.name, url: c.url, user: '', token: c.token };
    saveServers([...servers_(), s]); sh.close(); toast(t('serversAdded', { name: s.name })); navigate(`/videos?tab=servers&srv=${s.id}`, true);
    void import('../media/index').then((I) => I.syncServer(s)).catch(() => undefined);
  };
  const plexGo = h('button', { type: 'button', class: 'btn primary', hidden: true, onclick: async () => {
    plexGo.disabled = true; picks.replaceChildren(); plexAbort?.abort(); const ab = new AbortController(); plexAbort = ab;
    try {
      const P = await import('../media/plex'); status.textContent = t('checking');
      const pin = await P.plexPin(); status.textContent = t('plexWaiting', { code: pin.code });
      void openExternal(pin.authUrl);
      const token = await P.plexWaitToken(pin, ab.signal); status.textContent = t('checking');
      const found = await P.plexServers(token);
      if (!found.length) { status.textContent = t('plexNoServers'); return; }
      if (found.length === 1) { addPlex(found[0]); return; }
      status.textContent = t('plexPick');
      picks.replaceChildren(...found.map((c) => h('button', { type: 'button', class: 'video-folder', onclick: () => addPlex(c) }, h('span', { class: 'video-thumb' }, icon('tv')),
        h('span', { class: 'grow' }, h('b', { dir: 'auto' }, c.name), h('small', { class: 'src' }, [c.owned ? t('plexOwned') : t('plexShared'), c.available ? '' : t('plexOffline')].filter(Boolean).join(' · '))), icon('chevronRight'))));
    } catch (e) { if ((e as Error).name !== 'AbortError') status.textContent = (e as Error).message === 'expired' ? t('plexExpired') : String((e as Error).message ?? e); }
    finally { plexGo.disabled = false; }
  } }, icon('user'), t('plexSignIn')) as HTMLButtonElement;
  const go = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
    // (A media server's address may be typed bare — «nas.local» —: http and https, with and without its usual port, are tried.)
    const u = base(url.value); if (type === 'jellyfin' ? !u : !/^https?:\/\//.test(u)) { status.textContent = t('serversBadUrl'); return; }
    go.disabled = true; status.textContent = t('checking');
    try {
      const s: Server = { id: Date.now().toString(36), type, name: name.value.trim() || u.replace(/^https?:\/\//, ''), url: u, user: user.value.trim() };
      if (type === 'jellyfin') {
        const m = await ms(); const c = await m.connectFirst(u, s.user, pass.value, t('serversWrongLogin'));
        Object.assign(s, { url: c.url, token: c.token, userId: c.userId }); if (!name.value.trim()) s.name = c.url.replace(/^https?:\/\//, '');
      } else {
        s.pass = pass.value;
        const r = await request(u + '/', { method: 'PROPFIND', headers: { depth: '0', authorization: basic(s) } });
        if (r.status !== 207 && r.status !== 200) throw new Error(r.status === 401 ? t('serversWrongLogin') : `HTTP ${r.status}`);
      }
      saveServers([...servers_(), s]); sh.close(); toast(t('serversAdded', { name: s.name })); navigate(`/videos?tab=servers&srv=${s.id}`, true);
      if (s.type === 'jellyfin') void import('../media/index').then((I) => I.syncServer(s)).catch(() => undefined);
    } catch (e) { status.textContent = String((e as Error).message ?? e); go.disabled = false; }
  } }, icon('check'), t('serversConnect')) as HTMLButtonElement;
  sh.actions.append(go, plexGo);
}
type Entry = { id: string; name: string; folder: boolean; video: boolean; size?: number; image?: string; url?: string; headers?: Record<string, string>; sub?: string; seen?: boolean; progress?: number; startAt?: number; meta?: { title: string; season?: number; episode?: number }; jf?: import('../video/mediaServer').JfItem };
async function browse(out: HTMLElement, srvId: string, at?: string): Promise<void> {
  const s = servers_().find((x) => x.id === srvId); if (!s) { navigate('/videos?tab=servers', true); return; }
  // (A media server: the quality it is asked to send — the file as it is, or its own transcode capped for a slow link.)
  const quality = s.type === 'jellyfin' ? await ms().then((m) => pickButton(t('serversQuality'), m.QUALITIES.map((q) => [q.id, q.id === 'original' ? t('serversQualityOriginal') : localDigits(q.label)] as [string, string]), s.quality ?? 'original', (v) => { saveServers(servers_().map((x) => (x.id === s.id ? { ...x, quality: v === 'original' ? undefined : v } : x))); s.quality = v === 'original' ? undefined : v; }, t('close'))) : null;
  quality?.classList.add('srv-quality'); quality?.setAttribute('aria-label', t('serversQuality'));
  const crumb = h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), upServer), h('b', { class: 'grow', dir: 'auto' }, s.name), h('small', { class: 'src', dir: 'auto' }, at && s.type === 'webdav' ? decodeURIComponent(at) : ''), quality);
  const list = h('div', { class: 'videos-list' }, skeletonRows(6));
  out.append(crumb, list);
  try {
    const items: Entry[] = s.type === 'jellyfin' ? await jellyfin(s, at) : s.type === 'plex' ? await import('../media/plex').then((P) => P.plexBrowse(s, at)).catch((e: { status?: number }) => { throw e.status === 401 ? new Error(t('serversSignInAgain')) : e; }) : await webdav(s, at);
    const vids = items.filter((x) => x.video);
    const open = (x: Entry) => { if (x.folder) navigate(`/videos?tab=servers&srv=${s.id}&p=${encodeURIComponent(x.id)}`); else if (x.video) void playRemote(s, vids, vids.indexOf(x)); };
    const thumb = (x: Entry) => h('span', { class: 'video-thumb' }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : icon(x.folder ? 'folder' : x.video ? 'film' : 'file'), x.progress && !x.seen ? h('i', { class: 'video-prog', style: { width: `${x.progress * 100}%` } }) : null);
    const text = (x: Entry) => [h('b', { dir: 'auto' }, x.name), x.sub || x.size ? h('small', { class: 'src' }, [x.sub ?? '', x.size ? formatBytes(x.size) : ''].filter(Boolean).join(' · ')) : null];
    // (A media server's video: its watched mark set or taken away on the server, beside it.)
    const row = (x: Entry): HTMLElement => {
      if (!(x.video && x.jf)) return h('button', { type: 'button', class: x.folder ? 'video-folder' : 'video-row' + (x.seen ? ' seen' : ''), onclick: () => open(x) }, thumb(x), h('span', { class: 'grow' }, ...text(x)), x.folder ? icon('chevronRight') : null);
      const el = h('div', { class: 'video-row' + (x.seen ? ' seen' : '') }, thumb(x), h('button', { type: 'button', class: 'grow plain', onclick: () => open(x) }, ...text(x)),
        iconButton('check', x.seen ? t('serversMarkUnwatched') : t('serversMarkWatched'), async () => {
          const m = await ms(); const want = !x.seen;
          if (!(await m.setPlayed(s, x.id, want))) { toast(t('stateFailed'), 'error'); return; }
          x.seen = want; if (want) x.progress = undefined; if (x.jf?.UserData) { x.jf.UserData.Played = want; if (want) x.jf.UserData.PlaybackPositionTicks = 0; }
          el.replaceWith(row(x)); toast(want ? t('serversMarkedWatched', { name: x.name }) : t('serversMarkedUnwatched', { name: x.name }));
        }, { pressed: !!x.seen }));
      el.querySelector('.icon-btn')?.classList.add('srv-seen');
      return el;
    };
    list.replaceChildren(...(items.length ? items.map(row) : [h('p', { class: 'empty small' }, t('videosNone'))]));
  } catch (e) { list.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); }
}
/** A server's video: a media server's straight stream (its key in the address); WebDAV's through the app's own local
 *  relay where it can sign the request, else as it is. */
async function playRemote(s: Server, vids: Entry[], i: number): Promise<void> {
  if (s.type === 'jellyfin') { await playServer(s, vids, i); return; }
  const resolve = async (x: Entry) => { if (!x.url) return ''; if (x.headers && plug()?.proxyUrl) return (await plug()!.proxyUrl!({ url: x.url, headers: x.headers })).url; return x.url; };
  const near = vids.slice(Math.max(0, i - 30), i + 30);
  // (A media server's video carries its id there: the server told how far it got and when watched — src/media/report.ts.)
  const metaOf = (x: Entry) => (s.type === 'webdav' ? undefined : { title: x.meta?.title ?? x.name, season: x.meta?.season, episode: x.meta?.episode, srv: s.id, srvItem: x.id });
  const playlist = (await Promise.all(near.map(async (x) => ({ url: await resolve(x).catch(() => ''), name: x.name, meta: metaOf(x) })))).filter((x) => x.url);
  const url = await resolve(vids[i]); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  if (s.type === 'webdav' && !plug()?.proxyUrl && vids[i].headers) toast(t('serversNoRelay'));
  // (Its headers kept with it: another app reads it through the relay — on a computer too, where the page has none.)
  // (Plex: the subtitle files the server keeps beside it, loaded too.)
  const subtitles = s.type === 'plex' ? await import('../media/plex').then((P) => P.plexSubtitles(s, vids[i].id)) : [];
  await play(url, vids[i].name, { playlist, meta: metaOf(vids[i]), startAt: vids[i].startAt, ...(subtitles.length ? { subtitles } : {}), origin: vids[i].headers && vids[i].url ? { url: vids[i].url!, headers: vids[i].headers! } : undefined });
}
/** A media server's video: as the chosen quality allows (the file itself, or the server's transcode), from where it was
 *  left on the server, with its subtitles, its IMDb identity (tracking, Continue watching) and the server told what
 *  plays; its neighbours in the folder the same, as the playlist. */
async function playServer(s: Server, vids: Entry[], i: number): Promise<void> {
  const m = await ms(); const near = vids.slice(Math.max(0, i - 30), i + 30).filter((x) => x.jf);
  // (An episode's show's IMDb id, asked once per show — most folders are one season of one show.)
  const shows = new Map<string, string | undefined>();
  await Promise.all([...new Set(near.map((x) => x.jf!.Type === 'Episode' ? x.jf!.SeriesId : undefined).filter(Boolean) as string[])].map(async (id) => { shows.set(id, await m.seriesImdb(s, id)); }));
  // (mpv — Android, Windows — and another app play the server's HLS; the web view only when its video element does: Safari, iOS.)
  const plat = nativePlatform(); const canHls = plat === 'android' || plat === 'desktop' || document.createElement('video').canPlayType('application/vnd.apple.mpegurl') !== '';
  const item = (x: Entry) => { const j = x.jf!; const pb = m.playbackOf(s, j, s.quality, canHls); return { url: pb.url, name: x.name, meta: m.metaOf(j, j.SeriesId ? shows.get(j.SeriesId) : undefined), subtitles: pb.subtitles.length ? pb.subtitles : undefined, startAt: m.resumeAt(j), server: pb.report, hls: pb.hls }; };
  const playlist = near.map(item); const me = playlist[near.indexOf(vids[i])] ?? item(vids[i]);
  const { hls: _h, ...rest } = me; void _h;
  await play(me.url, me.name, { ...rest, playlist: playlist.length > 1 ? playlist.map(({ hls: _x, ...p }) => p) : undefined, origin: me.hls ? { url: me.url, headers: {}, hls: true } : undefined });
}
async function jellyfin(s: Server, parent?: string): Promise<Entry[]> {
  await ms(); const H = { 'x-emby-authorization': jfAuth(s.token), authorization: jfAuth(s.token), accept: 'application/json' };
  const path = parent ? `/Users/${s.userId}/Items?ParentId=${encodeURIComponent(parent)}&SortBy=SortName&SortOrder=Ascending&Fields=${MS!.ITEM_FIELDS}&EnableImageTypes=Primary,Thumb&Limit=500` : `/Users/${s.userId}/Views`;
  const r = await request(`${s.url}${path}`, { headers: H }); if (r.status === 401) throw new Error(t('serversSignInAgain')); if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const j = JSON.parse(r.body) as { Items: import('../video/mediaServer').JfItem[] };
  return j.Items.map((x) => {
    const video = ['Movie', 'Episode', 'Video', 'MusicVideo'].includes(x.Type);
    const sub = [x.Type === 'Episode' && x.IndexNumber ? `${x.ParentIndexNumber ? `S${x.ParentIndexNumber}` : ''}E${x.IndexNumber}` : '', x.ProductionYear ? String(x.ProductionYear) : '', x.RunTimeTicks ? dur(x.RunTimeTicks / 10000) : ''].filter(Boolean).join(' · ');
    return { id: x.Id, name: x.Name, folder: !!x.IsFolder, video, sub, seen: !!x.UserData?.Played, progress: x.UserData?.PlayedPercentage ? x.UserData.PlayedPercentage / 100 : undefined, image: `${s.url}/Items/${x.Id}/Images/Primary?maxHeight=180&quality=80&api_key=${s.token}`, url: video ? `${s.url}/Videos/${x.Id}/stream?static=true&api_key=${s.token}` : undefined, jf: video ? x : undefined };
  });
}
async function webdav(s: Server, at?: string): Promise<Entry[]> {
  const dir = at ? `${new URL(s.url).origin}${at}` : `${s.url}/`;
  const r = await request(dir, { method: 'PROPFIND', headers: { depth: '1', authorization: basic(s), 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getcontenttype/></d:prop></d:propfind>' });
  if (r.status === 401) throw new Error(t('serversWrongLogin')); if (r.status !== 207 && r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const doc = new DOMParser().parseFromString(r.body, 'application/xml'); const here = new URL(dir).pathname.replace(/\/?$/, '/');
  const out: Entry[] = [];
  for (const resp of Array.from(doc.getElementsByTagNameNS('DAV:', 'response'))) {
    const href = resp.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent ?? ''; const p = (() => { try { return new URL(href, dir).pathname; } catch { return href; } })();
    if (p.replace(/\/?$/, '/') === here) continue;
    const folder = resp.getElementsByTagNameNS('DAV:', 'collection').length > 0;
    const nm = resp.getElementsByTagNameNS('DAV:', 'displayname')[0]?.textContent || decodeURIComponent(p.replace(/\/$/, '').split('/').pop() ?? p);
    const size = Number(resp.getElementsByTagNameNS('DAV:', 'getcontentlength')[0]?.textContent ?? 0) || undefined;
    const video = !folder && VIDEO_RE.test(nm);
    out.push({ id: p, name: nm, folder, video, size, url: video ? `${new URL(s.url).origin}${p}` : undefined, headers: video ? { Authorization: basic(s) } : undefined });
  }
  return out.filter((x) => x.folder || x.video || /\.(srt|ass|vtt)$/i.test(x.name)).sort((a, b) => Number(b.folder) - Number(a.folder) || a.name.localeCompare(b.name, undefined, { numeric: true }));
}

/* ---------- followed channels and playlists: looked at now and then; new videos added on their own or counted ---------- */
async function followed(content: HTMLElement): Promise<void> {
  const m = await import('../video/follow'); const { videoEnabled } = await import('../video/ytdlp');
  const fmtAgo = (ms?: number) => { if (!ms) return t('followNever'); const mins = Math.round((Date.now() - ms) / 60000); return mins < 60 ? t('followMinutesAgo', { n: localDigits(mins) }) : mins < 1440 ? t('followHoursAgo', { n: localDigits(Math.round(mins / 60)) }) : t('followDaysAgo', { n: localDigits(Math.round(mins / 1440)) }); };
  const list = h('div', { class: 'dest-list' });
  const draw = () => {
    const fs = m.follows();
    list.replaceChildren(...(fs.length ? fs.map((f) => h('div', { class: 'dest-row' + (f.error ? ' off' : '') },
      icon(f.checking ? 'refresh' : f.auto ? 'download' : 'bell'),
      h('button', { type: 'button', class: 'grow plain files-main', onclick: () => editSheet(f) }, h('span', { class: 'name', dir: 'auto' }, f.title), h('small', { class: 'src', dir: 'auto' }, [f.auto ? t('followAuto') : t('followNotify'), t('followEvery', { h: localDigits(f.every) }), fmtAgo(f.lastAt), f.newCount ? t('followNewN', { n: localDigits(f.newCount) }) : '', f.error ? f.error : ''].filter(Boolean).join(' · '))),
      iconButton('refresh', t('followCheckNow'), () => { void m.check(f, true).then((n) => { toast(n ? t(f.auto ? 'followAdded' : 'followNew', { n: String(n) }) : t('followNothingNew')); draw(); }); draw(); }),
      iconButton('trash', t('delete'), () => { const was = m.follows(); m.unfollow(f.id); draw(); offerUndo(t('unfollowed', { name: f.title }), () => { m.saveFollows(was); draw(); }, () => { m.unfollow(f.id); draw(); }); }))) : [h('p', { class: 'empty small' }, t('followEmpty'))]));   // (undo-redo)
  };
  const editSheet = (f: import('../video/follow').Follow | null) => {
    const sh = openSheet(f ? f.title : t('followAdd'), t('cancel'));
    const url = h('input', { type: 'url', dir: 'ltr', value: f?.url ?? '', placeholder: 'https://example.com/@channel/videos', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const title = h('input', { type: 'text', dir: 'auto', value: f?.title && f.title !== f.url ? f.title : '', placeholder: t('followTitleHint') }) as HTMLInputElement;
    let every = f?.every ?? 6; const everyBtn = pickButton(t('followEveryLabel'), [['1', t('followEvery', { h: localDigits(1) })], ['3', t('followEvery', { h: localDigits(3) })], ['6', t('followEvery', { h: localDigits(6) })], ['12', t('followEvery', { h: localDigits(12) })], ['24', t('followEvery', { h: localDigits(24) })]], String(every), (v) => { every = Number(v); }, t('close'));
    const auto = h('input', { type: 'checkbox', checked: !!f?.auto }) as HTMLInputElement; const max = h('input', { type: 'number', value: String(f?.max ?? 5), min: '1', max: '50' }) as HTMLInputElement; const dir = h('input', { type: 'text', dir: 'ltr', value: f?.dir ?? '', placeholder: t('ruleDirHint') }) as HTMLInputElement;
    sh.body.append(h('p', { class: 'hint' }, t('followHint')), h('label', { class: 'field' }, h('span', null, t('followUrl')), url), h('label', { class: 'field' }, h('span', null, t('ruleName')), title), h('div', { class: 'row' }, h('span', null, t('followEveryLabel')), everyBtn),
      h('label', { class: 'check-row' }, auto, h('span', null, t('followAutoLabel'), h('small', { class: 'src' }, t('followAutoHint')))), h('label', { class: 'field row' }, h('span', { class: 'label' }, t('followMax')), max), h('label', { class: 'field' }, h('span', null, t('ruleDir')), dir));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const u = url.value.trim(); if (!/^https?:\/\//i.test(u)) { toast(t('invalidLink'), 'error'); return; } const all = m.follows(); const nf = f ? all.find((x) => x.id === f.id)! : m.newFollow(u); Object.assign(nf, { url: u, title: title.value.trim() || (f?.title ?? u), every, auto: auto.checked, max: Math.max(1, Number(max.value) || 5), dir: dir.value.trim() || undefined }); if (!f) all.push(nf); m.saveFollows(all); sh.close(); draw(); if (!f) void m.check(nf).then(draw); } }, icon('check'), t('save')));
  };
  content.replaceChildren(h('p', { class: 'hint' }, videoEnabled() ? t('followedHint') : t('videoYtdlpMissingLong')), list, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.tick(true).then(draw) }, icon('refresh'), t('followCheckAll')), h('button', { type: 'button', class: 'btn primary', onclick: () => editSheet(null) }, icon('plus'), t('followAdd'))));
  draw(); const off = m.onFollowsChange(draw); const mo = new MutationObserver(() => { if (!content.isConnected) { off(); mo.disconnect(); } }); mo.observe(document.body, { childList: true, subtree: true });
}
