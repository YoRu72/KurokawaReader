// Videos (the Player add-on's library — another player's): the phone's videos by folder (Android's media index, with
// its thumbnails), each with how far it was watched; the ones played lately, to carry on; and media servers —
// a media server (signed in, its libraries browsed, played straight from it) and WebDAV (a NAS, a cloud folder) — whose
// videos play in the app's player like any other. A video file can also be opened from anywhere.
import { safeDecode } from '../safeDecode';
import { h, icon, iconButton, toast, openSheet, pickButton } from '../ui/dom';
import { menuCards } from './menuCards';
import { emptyPlace } from '../ui/emptyPlace';
import { offerUndo } from '../ui/undo';
import { skeletonRows } from '../ui/cards';
import { t, formatBytes, localDigits } from '../i18n';
import { navigate, back } from '../router';
import { onBack } from '../ui/backstack';
import { tabLine } from '../ui/phoneHeader';
import { ktPlugin, nativePlatform, openExternal } from '../native';
import { getSettings, updateSettings } from '../settings';
import { request } from '../http';
import type { Route } from '../router';

type Plug = { proxyUrl?(o: { url: string; headers?: Record<string, string> }): Promise<{ url: string }> };
const plug = () => ktPlugin() as unknown as Plug | null;
type Server = NonNullable<ReturnType<typeof getSettings>['mediaServers']>[number];
const dur = (ms: number) => { const s = Math.round(ms / 1000); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(x).padStart(2, '0')}` : `${m}:${String(x).padStart(2, '0')}`); };
const VIDEO_RE = /\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mts|wmv|flv|3gp|mpg|mpeg|ogv)$/i;

/** What the open tab puts in a phone's bar: its buttons, and its rows of the bar's menu (icon, name, what it does). */
export type TopRow = [icon: string, name: string, run: () => void];
export interface VideosTop { set(buttons: HTMLElement[], rows: TopRow[]): void }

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
  const openLink = () => void import('./videoPlaylists').then((m) => m.playLinkSheet());
  // (A phone's bar: the open tab's own buttons — its search, its order —, and one menu for the rest.)
  const pc = document.documentElement.classList.contains('pc'); const own = h('span', { class: 'hd-own' }); let ownRows: TopRow[] = [];
  const top: VideosTop | undefined = pc ? undefined : { set: (buttons, rows) => { own.replaceChildren(...buttons); ownRows = rows; } };
  const scenes = () => navigate('/scenes');
  const menu = () => { const M = menuCards(openSheet(t('navVideos'), t('close'))); const [page, open, find] = [M.card(), M.card(), M.card()];
    for (const [ic, label, run] of ownRows) page.row(ic, label, run);
    open.row('link', t('plLink'), openLink); open.row('upload', t('videosOpenFile'), () => void openFile());
    find.row('subtitles', t('scnTitle'), scenes); find.row('search', t('findTitle'), () => navigate('/find')); };
  const root = h('div', { class: 'view videos-view' }, h('header', { class: 'topbar' }, h('div', { class: 'title' }, h('span', null, t('navVideos'))), h('div', { class: 'topbar-actions' }, ...(pc ? [iconButton('subtitles', t('scnTitle'), scenes), iconButton('link', t('plLink'), openLink), iconButton('upload', t('videosOpenFile'), () => void openFile())] : [own, iconButton('more', t('more'), menu)]))), fileIn, body) as HTMLElement & { dispose?: () => void };
  const TABS: [string, string, string][] = [['phone', nativePlatform() === 'android' ? t('videosPhone') : t('videosFiles'), 'folder'], ['recent', t('videosRecent'), 'history'], ['playlists', t('videosPlaylists'), 'list'], ...(nativePlatform() === 'android' || (window.kurokawaTools as unknown as { listDir?: unknown } | undefined)?.listDir ? [['shorts', t('vlShorts'), 'film'] as [string, string, string]] : []), ['servers', t('videosServers'), 'cloud'], ...(getSettings().addons.includes('video') ? [['followed', t('videosFollowed'), 'bell'] as [string, string, string]] : [])];
  const chips = h('div', { class: 'chips filter-chips' }, ...TABS.map(([k, label, ic]) => h('button', { type: 'button', class: 'chip' + (tab === k ? ' on' : ''), onclick: () => { try { localStorage.setItem('kt.videos.tab', k); } catch { /* */ } navigate(`/videos?tab=${k}`, true); } }, icon(ic), label)));
  if (pc) body.append(chips); else root.insertBefore(tabLine(chips, body), body);
  const content = h('div', { class: 'videos-content' }); body.append(content); const offs: (() => void)[] = [];
  // (The phone's own videos, Recent and Shorts: views/videosLocal.ts and videoShorts.ts, loaded with the tab.)
  if (tab === 'recent') void import('./videosLocal').then((m) => m.recentView(content, offs)); else if (tab === 'shorts') void import('./videoShorts').then((m) => m.shortsView(content, offs)); else if (tab === 'playlists') void import('./videoPlaylists').then((m) => m.playlistsTab(content, route.p, offs)); else if (tab === 'followed') void followed(content); else if (tab === 'servers') { if (route.srv?.startsWith('r:')) void import('./videoNetwork').then((m) => m.browseConn(content, route.srv!.slice(2), route.p)); else if (route.srv) void browse(content, route.srv, route.p); else servers(content); } else void import('./videosLocal').then((m) => m.localView(content, { folder: route.folder }, offs, top));
  // Back inside a folder (the phone's, a server's) or a playlist, as the arrow beside its name does: to where it was
  // opened from, else up a level — the tab is left only from its top. (A kept view, out of the page, answers nothing.)
  const unBack = onBack(() => { if (!root.isConnected) return false; if (tab === 'phone' && route.folder !== undefined) { const f = route.folder; void import('./videosLocal').then((m) => back(m.parentRoute(f)), () => upFolder()); return true; } if (tab === 'servers' && route.srv) { const b = content.querySelector<HTMLButtonElement>('.videos-crumb button[data-icon="back"]'); if (b) b.click(); else upServer(); return true; } if (tab === 'playlists' && route.p) { back('/videos?tab=playlists'); return true; } return false; }, 'drill', 'videos folder');
  root.dispose = () => { unBack(); offs.forEach((f) => f()); };
  return root;
}

/** Out of a phone folder (its page did not load); out of a server's folder. */
const upFolder = () => back('/videos?tab=phone');
const upServer = () => back('/videos?tab=servers');

/* ---------- playing ---------- */
async function play(url: string, name: string, o: import('./player').PlayOpts = {}): Promise<void> {
  const { openPlayer } = await import('./player'); await openPlayer(url, name, o);
}
async function urlOf(path: string): Promise<string | null> { const { localFileUrl } = await import('../player/files'); return localFileUrl(path); }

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
  const list = servers_(); const files = () => void import('./videoNetwork').then((m) => m.networkSection(out));
  if (!list.length) { out.append(emptyPlace('cloud', t('serversNone'), t('serversHint'), ['plus', t('serversAdd'), () => addServer()])); files(); return; }
  out.append(h('p', { class: 'hint' }, t('serversHint')),
    h('div', { class: 'videos-list' }, ...list.map((s) => { const badge = h('span', { class: 'srv-state' }); const addr = h('small', { class: 'src', dir: 'ltr' }, `${kindName(s)} · ${s.type === 'plex' ? s.url.replace(/^https?:\/\//, '') : s.url}`);
      // (Whether it answers now — and, a media server not at its saved address, the same host's other addresses tried.)
      const show = (st: string) => { badge.className = `srv-state ${st}`; badge.textContent = st === 'online' ? t('serversOnline') : st === 'offline' ? t('serversOffline') : t('checking'); addr.textContent = `${kindName(s)} · ${s.type === 'plex' ? s.url.replace(/^https?:\/\//, '') : s.url}`; };
      show(MS?.healthOf(s.id) ?? 'checking'); void ms().then((m) => m.probe(s, show));
      return h('div', { class: 'video-folder', dataset: { srv: s.id } }, h('span', { class: 'video-thumb' }, icon(s.type === 'webdav' ? 'cloud' : 'tv')),
      h('button', { type: 'button', class: 'grow plain', onclick: () => navigate(`/videos?tab=servers&srv=${s.id}`) }, h('b', { dir: 'auto' }, s.name), h('span', { class: 'srv-line' }, badge, addr)),
      // (Its library read whole, for the titles' pages: src/media/index.ts. WebDAV has no ids to match.)
      s.type === 'webdav' ? null : iconButton('refresh', t('serversSync'), (ev) => void syncNow(s, ev.currentTarget as HTMLButtonElement)),
      iconButton('more', t('more'), (e) => serverMenu(s, e))); })),
    h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn primary', onclick: () => addServer() }, icon('plus'), t('serversAdd'))));
  // (This device as a cast target for the media servers above — «Play on» in Jellyfin: video/jellyfinRemote.ts.)
  if (list.some((s) => s.type === 'jellyfin')) void import('../video/jellyfinRemote').then((jr) => {
    const sw = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'jf-remote', checked: jr.jfRemoteOn(), onchange: () => jr.setJfRemote(sw.checked) }) as HTMLInputElement;
    const cast = h('label', { class: 'row switch-row jf-remote-row' }, h('span', null, t('jfCast'), h('small', { class: 'src' }, t('jfCastHint'))), sw);
    out.querySelector('.row-actions')?.after(cast);
  });
  // (The Files add-on's network connections — SMB, FTP, SFTP, WebDAV — streamed with seeking: views/videoNetwork.ts.)
  files();
}
/** A media server's menu: edit it (a new password, address or name — no remove and add again), or remove it. */
function serverMenu(s: Server, at?: Event): void {
  const sh = openSheet(s.name, t('close'), { at });
  sh.body.append(h('p', { class: 'src menu-sub', dir: 'ltr' }, s.url)); const M = menuCards(sh);
  if (s.type !== 'plex') M.card().row('pen', t('remoteEdit'), () => addServer(s));
  M.card().row('trash', t('delete'), () => { if (!confirm(t('serversRemoveAsk', { name: s.name }))) return; saveServers(servers_().filter((x) => x.id !== s.id)); void import('../media/index').then((I) => I.forgetIndex(s.id)); navigate('/videos?tab=servers', true); }, { danger: true });
}
const kindName = (s: Server) => (s.type === 'jellyfin' ? t('serverMedia') : s.type === 'plex' ? 'Plex' : 'WebDAV');
/** The server's library read again (its films, shows and episodes matched to the catalogue's titles), said in a toast. */
async function syncNow(s: Server, btn?: HTMLButtonElement): Promise<void> {
  if (btn) { btn.disabled = true; btn.classList.add('spin'); }
  try { const I = await import('../media/index'); const n = await I.syncServer(s); toast(t('serversSynced', { name: s.name, movies: localDigits(n.movies), shows: localDigits(n.shows), episodes: localDigits(n.episodes) })); }
  catch (e) { toast(`${s.name}: ${(e as { status?: number }).status === 401 ? t('serversSignInAgain') : String((e as Error).message ?? e)}`, 'error'); }
  finally { if (btn) { btn.disabled = false; btn.classList.remove('spin'); } }
}
/** A media server, a Plex account's server or a WebDAV folder added — or, given one, edited in place (its address,
 *  sign-in or name; a media server keeps its sign-in when no new password is typed). WebDAV: anonymous (no sign-in)
 *  and HTTPS or not. */
function addServer(was?: Server): void {
  const sh = openSheet(was ? t('remoteEdit') : t('serversAdd'), t('close'), { onClose: () => plexAbort?.abort() }); let type: Server['type'] = was?.type ?? 'jellyfin'; let plexAbort: AbortController | null = null;
  const url = h('input', { type: 'url', dir: 'ltr', placeholder: 'http://192.168.1.10:8096', value: was ? (was.type === 'webdav' ? was.url.replace(/^https?:\/\//i, '') : was.url) : '' }) as HTMLInputElement;
  const user = h('input', { type: 'text', dir: 'ltr', autocomplete: 'username', placeholder: t('serversUser'), value: was?.user ?? '' }) as HTMLInputElement;
  const pass = h('input', { type: 'password', dir: 'ltr', autocomplete: 'current-password', placeholder: was ? t('remotePassKept') : t('password') }) as HTMLInputElement;
  const name = h('input', { type: 'text', dir: 'auto', placeholder: t('serversName'), value: was?.name ?? '' }) as HTMLInputElement;
  const note = h('p', { class: 'hint' });
  const anon = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'srv-anon', checked: !!was && was.type === 'webdav' && !was.user, onchange: () => layout() }) as HTMLInputElement;
  const https = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'srv-https', checked: !was || !/^http:\/\//i.test(was.url) }) as HTMLInputElement;
  const rowAnon = h('label', { class: 'row switch-row' }, h('span', null, t('netAnon'), h('small', { class: 'src' }, t('netAnonHint'))), anon);
  const rowHttps = h('label', { class: 'row switch-row' }, h('span', null, t('netHttps'), h('small', { class: 'src' }, t('netHttpsHint'))), https);
  // (Plex: no address nor password here — the account's own sign-in page, then its servers: src/media/plex.ts.)
  const layout = () => { const dav = type === 'webdav'; const plex = type === 'plex'; url.placeholder = dav ? 'nas.local/dav/Videos' : 'http://192.168.1.10:8096'; note.textContent = dav ? t('serversWebdavNote') : plex ? t('plexHint') : '';
    rowAnon.hidden = !dav; rowHttps.hidden = !dav; url.hidden = plex; name.hidden = plex; user.hidden = plex || (dav && anon.checked); pass.hidden = plex || (dav && anon.checked); go.hidden = plex; plexGo.hidden = !plex; };
  const kind = pickButton(t('serversType'), [['jellyfin', t('serverMedia')], ...(was ? [] : [['plex', 'Plex'] as [Server['type'], string]]), ['webdav', 'WebDAV']], type, (v) => { type = v; picks.replaceChildren(); status.textContent = ''; layout(); }, t('close'));
  const status = h('p', { class: 'src', dir: 'auto' }); const picks = h('div', { class: 'videos-list plex-picks' });
  sh.body.append(h('div', { class: 'row' }, h('span', null, t('serversType')), kind), url, rowHttps, rowAnon, user, pass, name, note, status, picks);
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
    const typed = base(url.value); const u = type === 'webdav' ? `${https.checked ? 'https' : 'http'}://${typed.replace(/^https?:\/\//i, '')}` : typed;
    if (!typed) { status.textContent = t('serversBadUrl'); return; }
    go.disabled = true; status.textContent = t('checking');
    try {
      const s: Server = { ...(was?.type === type ? was : {}), id: was?.id ?? Date.now().toString(36), type, name: name.value.trim() || u.replace(/^https?:\/\//, ''), url: u, user: type === 'webdav' && anon.checked ? '' : user.value.trim() };
      if (type === 'jellyfin') {
        // (Edited with no new password: the sign-in kept, only its name changed.)
        if (!(was?.type === 'jellyfin' && was.token && !pass.value && u === was.url && s.user === was.user)) {
          const m = await ms(); const c = await m.connectFirst(u, s.user, pass.value, t('serversWrongLogin'));
          Object.assign(s, { url: c.url, token: c.token, userId: c.userId }); if (!name.value.trim()) s.name = c.url.replace(/^https?:\/\//, '');
        }
      } else {
        s.pass = anon.checked ? '' : pass.value || (was?.type === 'webdav' ? was.pass : '') || '';
        const r = await request(u + '/', { method: 'PROPFIND', headers: { depth: '0', ...(s.user ? { authorization: basic(s) } : {}) } });
        if (r.status !== 207 && r.status !== 200) throw new Error(r.status === 401 ? t('serversWrongLogin') : `HTTP ${r.status}`);
      }
      saveServers(was ? servers_().map((x) => (x.id === was.id ? s : x)) : [...servers_(), s]); sh.close(); toast(t(was ? 'saved' : 'serversAdded', { name: s.name }));
      navigate(was ? '/videos?tab=servers' : `/videos?tab=servers&srv=${s.id}`, true);
      if (s.type === 'jellyfin') void import('../media/index').then((I) => I.syncServer(s)).catch(() => undefined);
    } catch (e) { status.textContent = String((e as Error).message ?? e); go.disabled = false; }
  } }, icon('check'), t('serversConnect')) as HTMLButtonElement;
  layout();
  sh.actions.append(go, plexGo);
}
type Entry = { id: string; name: string; folder: boolean; video: boolean; size?: number; mtime?: number; image?: string; url?: string; headers?: Record<string, string>; sub?: string; seen?: boolean; progress?: number; startAt?: number; meta?: { title: string; season?: number; episode?: number }; jf?: import('../video/mediaServer').JfItem };
async function browse(out: HTMLElement, srvId: string, at?: string): Promise<void> {
  const s = servers_().find((x) => x.id === srvId); if (!s) { navigate('/videos?tab=servers', true); return; }
  // (A media server: the quality it is asked to send — the file as it is, or its own transcode capped for a slow link.)
  const quality = s.type === 'jellyfin' ? await ms().then((m) => pickButton(t('serversQuality'), m.QUALITIES.map((q) => [q.id, q.id === 'original' ? t('serversQualityOriginal') : localDigits(q.label)] as [string, string]), s.quality ?? 'original', (v) => { saveServers(servers_().map((x) => (x.id === s.id ? { ...x, quality: v === 'original' ? undefined : v } : x))); s.quality = v === 'original' ? undefined : v; }, t('close'))) : null;
  quality?.classList.add('srv-quality'); quality?.setAttribute('aria-label', t('serversQuality'));
  // (WebDAV: the network folders' choices — sort, hidden files, pictures — a tap away; a change draws the folder again.)
  const opts = s.type === 'webdav' ? await import('./videoNetwork').then((m) => m.netOptionsButton(() => navigate(location.hash.slice(1), true))) : null;
  const crumb = h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), upServer), h('b', { class: 'grow', dir: 'auto' }, s.name), h('small', { class: 'src', dir: 'auto' }, at && s.type === 'webdav' ? safeDecode(at) : ''), quality, opts);
  const list = h('div', { class: 'videos-list' }, skeletonRows(6));
  out.append(crumb, list);
  try {
    const items: Entry[] = s.type === 'jellyfin' ? await jellyfin(s, at) : s.type === 'plex' ? await import('../media/plex').then((P) => P.plexBrowse(s, at)).catch((e: { status?: number }) => { throw e.status === 401 ? new Error(t('serversSignInAgain')) : e; }) : await webdav(s, at);
    const vids = items.filter((x) => x.video);
    const open = (x: Entry) => { if (x.folder) navigate(`/videos?tab=servers&srv=${s.id}&p=${encodeURIComponent(x.id)}`); else if (x.video) void playRemote(s, vids, vids.indexOf(x)); };
    const net = s.type === 'webdav' ? await import('./videoNetwork') : null;
    const thumb = (x: Entry) => { const b = h('span', { class: 'video-thumb' }, x.image ? h('img', { src: x.image, alt: '', loading: 'lazy' }) : icon(x.folder ? 'folder' : x.video ? 'film' : 'file'), x.progress && !x.seen ? h('i', { class: 'video-prog', style: { width: `${x.progress * 100}%` } }) : null);
      // (A WebDAV video's picture, when chosen: a frame read through the phone's relay, its sign-in kept there.)
      if (net && x.video && x.url) net.netThumb(b, `dav:${x.url}:${x.mtime ?? 0}`, () => (x.headers ? net.relayed(x.url!, x.headers) : Promise.resolve(x.url!)), x.name);
      return b; };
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
  // (LIB-03) The whole folder as the queue — a season of 150 episodes plays on to its end.
  // (A media server's video carries its id there: the server told how far it got and when watched — src/media/report.ts.)
  const metaOf = (x: Entry) => (s.type === 'webdav' ? undefined : { title: x.meta?.title ?? x.name, season: x.meta?.season, episode: x.meta?.episode, srv: s.id, srvItem: x.id });
  const url = await resolve(vids[i]).catch(() => ''); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  // (Only the one tapped goes through the relay now; the others are stubs whose relay address is asked when each plays
  // — player.ts openItem —, so a folder of hundreds opens as fast as one video.)
  const relayed = (x: Entry) => !!(x.headers && plug()?.proxyUrl);
  // (A relayed file's address is signed anew each time: its place and watched mark kept under its own address — as
  // another app's play keeps them, views/player.ts —, the stub's row in the queue sheet reading the same.)
  const memKey = (x: Entry) => (relayed(x) && x.url ? x.url : undefined);
  const playlist = vids.map((x, k) => (k === i ? { url, name: x.name, meta: metaOf(x), memKey: memKey(x) } : !x.url ? null : relayed(x) ? { url: `kt-lazy:${s.id}:${k}:${x.url}`, name: x.name, meta: metaOf(x), resolve: () => resolve(x), memKey: memKey(x) } : { url: x.url, name: x.name, meta: metaOf(x) })).filter((x): x is NonNullable<typeof x> => !!x);
  if (s.type === 'webdav' && !plug()?.proxyUrl && vids[i].headers) toast(t('serversNoRelay'));
  // (Its headers kept with it: another app reads it through the relay — on a computer too, where the page has none.)
  // (Plex: the subtitle files the server keeps beside it, loaded too.)
  const subtitles = s.type === 'plex' ? await import('../media/plex').then((P) => P.plexSubtitles(s, vids[i].id)) : [];
  await play(url, vids[i].name, { playlist, meta: metaOf(vids[i]), memKey: memKey(vids[i]), startAt: vids[i].startAt, ...(subtitles.length ? { subtitles } : {}), origin: vids[i].headers && vids[i].url ? { url: vids[i].url!, headers: vids[i].headers! } : undefined });
}
/** A media server's video: as the chosen quality allows (the file itself, or the server's transcode), from where it was
 *  left on the server, with its subtitles, its IMDb identity (tracking, Continue watching) and the server told what
 *  plays; its neighbours in the folder the same, as the playlist. */
async function playServer(s: Server, vids: Entry[], i: number): Promise<void> {
  const m = await ms(); const near = vids.filter((x) => x.jf); // (LIB-03) the whole folder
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
  const r = await request(dir, { method: 'PROPFIND', headers: { depth: '1', ...(s.user ? { authorization: basic(s) } : {}), 'content-type': 'application/xml' }, body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:displayname/><d:resourcetype/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/></d:prop></d:propfind>' });
  if (r.status === 401) throw new Error(t('serversWrongLogin')); if (r.status !== 207 && r.status !== 200) throw new Error(`HTTP ${r.status}`);
  const doc = new DOMParser().parseFromString(r.body, 'application/xml'); const here = new URL(dir).pathname.replace(/\/?$/, '/');
  const out: Entry[] = [];
  for (const resp of Array.from(doc.getElementsByTagNameNS('DAV:', 'response'))) {
    const href = resp.getElementsByTagNameNS('DAV:', 'href')[0]?.textContent ?? ''; const p = (() => { try { return new URL(href, dir).pathname; } catch { return href; } })();
    if (p.replace(/\/?$/, '/') === here) continue;
    const folder = resp.getElementsByTagNameNS('DAV:', 'collection').length > 0;
    const nm = resp.getElementsByTagNameNS('DAV:', 'displayname')[0]?.textContent || safeDecode(p.replace(/\/$/, '').split('/').pop() ?? p);
    const size = Number(resp.getElementsByTagNameNS('DAV:', 'getcontentlength')[0]?.textContent ?? 0) || undefined;
    const video = !folder && VIDEO_RE.test(nm); const mtime = Date.parse(resp.getElementsByTagNameNS('DAV:', 'getlastmodified')[0]?.textContent ?? '') || undefined;
    out.push({ id: p, name: nm, folder, video, size, mtime, url: video ? `${new URL(s.url).origin}${p}` : undefined, headers: video && s.user ? { Authorization: basic(s) } : undefined });
  }
  // (The network folders' sort, order and hidden files: video/netView.ts.)
  const { arrange } = await import('../video/netView');
  return arrange(out.filter((x) => x.folder || x.video || /\.(srt|ass|vtt)$/i.test(x.name)));
}

/* ---------- followed channels and playlists: looked at now and then; new videos added on their own or counted ---------- */
async function followed(content: HTMLElement): Promise<void> {
  const m = await import('../video/follow'); const { videoEnabled } = await import('../video/ytdlp');
  const fmtAgo = (ms?: number) => { if (!ms) return t('followNever'); const mins = Math.round((Date.now() - ms) / 60000); return mins < 60 ? t('followMinutesAgo', { n: localDigits(mins) }) : mins < 1440 ? t('followHoursAgo', { n: localDigits(Math.round(mins / 60)) }) : t('followDaysAgo', { n: localDigits(Math.round(mins / 1440)) }); };
  const list = h('div', { class: 'dest-list' }); const hint = h('p', { class: 'hint' }, videoEnabled() ? t('followedHint') : t('videoYtdlpMissingLong'));
  const bar = h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.tick(true).then(draw) }, icon('refresh'), t('followCheckAll')), h('button', { type: 'button', class: 'btn primary', onclick: () => editSheet(null) }, icon('plus'), t('followAdd')));
  const draw = () => {
    const fs = m.follows(); hint.hidden = bar.hidden = !fs.length;
    list.replaceChildren(...(fs.length ? fs.map((f) => h('div', { class: 'dest-row' + (f.error ? ' off' : '') },
      icon(f.checking ? 'refresh' : f.auto ? 'download' : 'bell'),
      h('button', { type: 'button', class: 'grow plain files-main', onclick: () => editSheet(f) }, h('span', { class: 'name', dir: 'auto' }, f.title), h('small', { class: 'src', dir: 'auto' }, [f.auto ? t('followAuto') : t('followNotify'), t('followEvery', { h: localDigits(f.every) }), fmtAgo(f.lastAt), f.newCount ? t('followNewN', { n: localDigits(f.newCount) }) : '', f.error ? f.error : ''].filter(Boolean).join(' · '))),
      iconButton('refresh', t('followCheckNow'), () => { void m.check(f, true).then((n) => { toast(n ? t(f.auto ? 'followAdded' : 'followNew', { n: String(n) }) : t('followNothingNew')); draw(); }); draw(); }),
      iconButton('trash', t('delete'), () => { const all = m.follows(); const at = all.findIndex((x) => x.id === f.id); const was = all[at] ?? f; m.unfollow(f.id); draw(); offerUndo(t('unfollowed', { name: f.title }), () => { m.refollow(was, at); draw(); }, () => { m.unfollow(f.id); draw(); }); }))) : [emptyPlace('bell', t('followEmpty'), hint.textContent!, ['plus', t('followAdd'), () => editSheet(null)])]));   // (undo-redo)
  };
  const editSheet = (f: import('../video/follow').Follow | null) => {
    const sh = openSheet(f ? f.title : t('followAdd'), t('cancel'));
    const url = h('input', { type: 'url', dir: 'ltr', value: f?.url ?? '', placeholder: 'https://example.com/@channel/videos', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
    const title = h('input', { type: 'text', dir: 'auto', value: f?.title && f.title !== f.url ? f.title : '', placeholder: t('followTitleHint') }) as HTMLInputElement;
    let every = f?.every ?? 6; const everyBtn = pickButton(t('followEveryLabel'), [['1', t('followEvery', { h: localDigits(1) })], ['3', t('followEvery', { h: localDigits(3) })], ['6', t('followEvery', { h: localDigits(6) })], ['12', t('followEvery', { h: localDigits(12) })], ['24', t('followEvery', { h: localDigits(24) })]], String(every), (v) => { every = Number(v); }, t('close'));
    const auto = h('input', { type: 'checkbox', checked: !!f?.auto }) as HTMLInputElement; const max = h('input', { type: 'number', value: String(f?.max ?? 5), min: '1', max: '50' }) as HTMLInputElement; const dir = h('input', { type: 'text', dir: 'ltr', value: f?.dir ?? '', placeholder: t('ruleDirHint') }) as HTMLInputElement;
    sh.body.append(h('p', { class: 'hint' }, t('followHint')), h('label', { class: 'field' }, h('span', null, t('followUrl')), url), h('label', { class: 'field' }, h('span', null, t('ruleName')), title), h('div', { class: 'row' }, h('span', null, t('followEveryLabel')), everyBtn),
      h('label', { class: 'check-row' }, auto, h('span', null, t('followAutoLabel'), h('small', { class: 'src' }, t('followAutoHint')))), h('label', { class: 'field row' }, h('span', { class: 'label' }, t('followMax')), max), h('label', { class: 'field' }, h('span', null, t('ruleDir')), dir));
    sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { const u = url.value.trim(); if (!/^https?:\/\//i.test(u)) { toast(t('invalidLink'), 'error'); return; } const nf = f ?? m.newFollow(u); const patch = { url: u, title: title.value.trim() || (f && f.url === u ? f.title : u), every, auto: auto.checked, max: Math.max(1, Number(max.value) || 5), dir: dir.value.trim() || undefined }; if (f) m.setFollow(f.id, patch); else m.addFollow({ ...nf, ...patch }); sh.close(); draw(); if (!f || f.url !== u) void m.check(nf).then(draw); } }, icon('check'), t('save')));
  };
  content.replaceChildren(hint, list, bar);
  draw(); const off = m.onFollowsChange(draw); const mo = new MutationObserver(() => { if (!content.isConnected) { off(); mo.disconnect(); } }); mo.observe(document.body, { childList: true, subtree: true });
}
