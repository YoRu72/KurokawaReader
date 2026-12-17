// The Videos page's network connections (Android): the Files add-on's saved connections — SMB, FTP/FTPS, SFTP, WebDAV —
// listed with the media servers, each with whether it answers (connected / offline), edited in place (a changed
// password needs no remove-and-add), connected at the app's start when chosen, and the local network searched for
// servers. A connection's folders browsed with the network folders' sort, hidden-files and pictures choices
// (video/netView.ts), and its videos streamed straight into mpv with seeking — the phone's own local stream reads the
// file from where mpv asks (KtStream /remote) — instead of a whole copy first. Also: the network folders' options sheet
// and their pictures, for WebDAV too (views/videos.ts).
import { h, icon, iconButton, toast, openSheet, pickButton } from '../ui/dom';
import { t, formatBytes } from '../i18n';
import { navigate } from '../router';
import { ktPlugin } from '../native';
import { netView, setNetView, arrange } from '../video/netView';
import type { Conn } from './filesRemote';

const VIDEO_RE = /\.(mp4|mkv|webm|avi|mov|m4v|ts|m2ts|mts|wmv|flv|3gp|mpg|mpeg|ogv)$/i;
const STREAMABLE: Conn['kind'][] = ['smb', 'ftp', 'ftps', 'sftp', 'webdav', 'nextcloud'];
type SPlug = { remoteStreamUrl?(o: { id: string; path: string }): Promise<{ url: string }>; proxyUrl?(o: { url: string; headers: Record<string, string> }): Promise<{ url: string }> };
const splug = () => ktPlugin() as unknown as SPlug | null;
const fr = () => import('./filesRemote');

/* ---------- whether each answers; connected at the start when chosen ---------- */
const AUTO = 'kt.videos.autoConnect';
export const autoConnectIds = (): string[] => { try { return JSON.parse(localStorage.getItem(AUTO) ?? '[]') as string[]; } catch { return []; } };
const setAuto = (id: string, on: boolean): void => { const s = new Set(autoConnectIds()); if (on) s.add(id); else s.delete(id); try { localStorage.setItem(AUTO, JSON.stringify([...s])); } catch { /* full */ } };
type State = 'checking' | 'online' | 'offline';
const states = new Map<string, State>(); const waiting = new Map<string, Promise<State>>();
/** Whether a connection answers now (its start folder listed; once per run unless asked again). */
export function probeConn(c: Pick<Conn, 'id' | 'path'>, again = false): Promise<State> {
  const had = waiting.get(c.id); if (had && !again) return had;
  states.set(c.id, 'checking');
  const p = (async (): Promise<State> => {
    const m = await fr(); const rp = m.rplug(); if (!rp) return 'offline';
    try { await Promise.race([rp.remoteList({ id: c.id, path: c.path || '/' }), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 15000))]); return 'online'; } catch { return 'offline'; }
  })().then((s) => { states.set(c.id, s); return s; });
  waiting.set(c.id, p); return p;
}
/** At the app's start: the connections chosen to connect then. */
export async function autoConnect(): Promise<void> {
  const ids = autoConnectIds(); if (!ids.length) return;
  const m = await fr(); if (!m.rplug()) return;
  for (const c of await m.connections()) if (ids.includes(c.id)) void probeConn(c);
}

/** The Servers tab's part: the network connections, with their state, edit, connect-at-start, add, and the LAN search. */
export async function networkSection(out: HTMLElement): Promise<void> {
  const m = await fr(); if (!m.rplug()) return;
  const box = h('section', { class: 'net-section' });
  const draw = async () => {
    m.forget(); const list = (await m.connections()).filter((c) => STREAMABLE.includes(c.kind));
    const auto = autoConnectIds();
    box.replaceChildren(h('p', { class: 'pl-head' }, t('netConnections')), h('p', { class: 'hint' }, t('netConnHint')),
      h('div', { class: 'videos-list' }, ...(list.length ? list.map((c) => {
        const badge = h('span', { class: 'srv-state' }); const addr = h('small', { class: 'src', dir: 'ltr' }, m.describe(c));
        const show = (st: State) => { badge.className = `srv-state ${st}`; badge.textContent = st === 'online' ? t('netConnected') : st === 'offline' ? t('serversOffline') : t('checking'); };
        show(states.get(c.id) ?? 'checking'); void probeConn(c).then(show);
        return h('div', { class: 'video-folder net-row', 'data-conn': c.id }, h('span', { class: 'video-thumb' }, icon(m.kindIcon(c.kind))),
          h('button', { type: 'button', class: 'grow plain', onclick: () => navigate(`/videos?tab=servers&srv=r:${encodeURIComponent(c.id)}`) }, h('b', { dir: 'auto' }, c.name), h('span', { class: 'srv-line' }, badge, addr), auto.includes(c.id) ? h('small', { class: 'src' }, t('netAutoOn')) : null),
          iconButton('more', t('more'), (e) => connMenu(c, e, () => void draw())));
      }) : [h('p', { class: 'empty small' }, t('netNone'))])),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn text small', onclick: () => m.scanSheet(() => void draw()) }, icon('wifi'), t('netScan')),
        h('button', { type: 'button', class: 'btn tonal', onclick: () => m.connectionSheet(null, () => void draw()) }, icon('plus'), t('netAdd'))));
  };
  out.append(box); await draw();
}
function connMenu(c: Conn, at: Event | undefined, done: () => void): void {
  const sh = openSheet(c.name, t('close'), { at });
  const on = autoConnectIds().includes(c.id);
  const sw = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'net-auto', checked: on, onchange: () => { setAuto(c.id, sw.checked); done(); } }) as HTMLInputElement;
  const row = (ic: string, label: string, fn: () => void) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); fn(); } }, icon(ic), h('span', { class: 'grow' }, label));
  sh.body.append(h('label', { class: 'row switch-row' }, h('span', null, t('netAuto'), h('small', { class: 'src' }, t('netAutoHint'))), sw),
    h('div', { class: 'dest-list' },
      row('refresh', t('netCheckNow'), () => void probeConn(c, true).then(done)),
      row('pen', t('remoteEdit'), () => void fr().then((m) => m.connectionSheet(c, () => { waiting.delete(c.id); done(); }))),
      row('trash', t('delete'), () => { if (!confirm(t('serversRemoveAsk', { name: c.name }))) return; void fr().then(async (m) => { await m.rplug()?.remoteRemove({ id: c.id }); m.forget(); setAuto(c.id, false); done(); }); })));
}

/* ---------- the network folders' options and pictures ---------- */
/** The sort / hidden / pictures choices, as a button for a folder's bar; `redraw` after a change. */
export function netOptionsButton(redraw: () => void): HTMLElement {
  return iconButton('sort', t('netViewTitle'), () => {
    const sh = openSheet(t('netViewTitle'), t('close')); const v = netView();
    const sw = (label: string, hint: string, on: boolean, set: (x: boolean) => void) => { const c = h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: () => set(c.checked) }) as HTMLInputElement; return h('label', { class: 'row switch-row' }, h('span', null, label, h('small', { class: 'src' }, hint)), c); };
    sh.body.append(
      h('div', { class: 'row' }, h('span', null, t('sortBy')), pickButton(t('sortBy'), [['name', t('sortName')], ['date', t('netSortDate')], ['size', t('sortSize')]], v.sort, (x) => { setNetView({ sort: x }); redraw(); }, t('close'))),
      sw(t('netDesc'), t('netDescHint'), v.desc, (x) => { setNetView({ desc: x }); redraw(); }),
      sw(t('netHidden'), t('netHiddenHint'), v.hidden, (x) => { setNetView({ hidden: x }); redraw(); }),
      sw(t('netThumbs'), t('netThumbsHint'), v.thumbs, (x) => {
        // (Each picture reads part of a video over the network: said before it is turned on.)
        if (x && !confirm(t('netThumbsAsk'))) { sh.close(); return; }
        setNetView({ thumbs: x }); redraw();
      }));
  });
}
/** A network video's picture (when chosen): a frame drawn from its local stream. */
export function netThumb(box: HTMLElement, key: string, url: () => Promise<string>, name: string): void {
  if (!netView().thumbs) return;
  void import('../ui/thumbs').then((m) => m.lazyThumb(box, `net:${key}`, async () => { const u = await url(); return u ? m.drawThumb(u, name, 240, true) : null; }, (u) => m.placeImg(box, u)));
}
/** WebDAV's address through the phone's relay (its sign-in in the headers): for a picture. */
export async function relayed(url: string, headers: Record<string, string>): Promise<string> { const p = splug(); return p?.proxyUrl ? (await p.proxyUrl({ url, headers })).url : ''; }

/* ---------- a connection's folders ---------- */
type RE = { name: string; path: string; folder: boolean; size?: number; mtime?: number; video: boolean };
export async function browseConn(out: HTMLElement, id: string, at?: string): Promise<void> {
  const m = await fr(); const c = (await m.connections()).find((x) => x.id === id);
  if (!c) { navigate('/videos?tab=servers', true); return; }
  const here = at || c.path || '/';
  const list = h('div', { class: 'videos-list' }, h('div', { class: 'spinner small' }));
  const up = () => { if (here === (c.path || '/') || here === '/') navigate('/videos?tab=servers'); else navigate(`/videos?tab=servers&srv=r:${encodeURIComponent(id)}&p=${encodeURIComponent(here.replace(/\/[^/]+\/?$/, '') || '/')}`); };
  let items: RE[] = [];
  const draw = () => {
    const shown = arrange(items); const vids = shown.filter((x) => x.video);
    list.replaceChildren(...(shown.length ? shown.map((x) => {
      const tb = h('span', { class: 'video-thumb' }, icon(x.folder ? 'folder' : 'film'));
      if (x.video) netThumb(tb, `${id}:${x.path}:${x.mtime ?? 0}`, () => streamUrl(id, x.path), x.name);
      return h('button', { type: 'button', class: x.folder ? 'video-folder' : 'video-row', onclick: () => { if (x.folder) navigate(`/videos?tab=servers&srv=r:${encodeURIComponent(id)}&p=${encodeURIComponent(x.path)}`); else void playConn(id, vids, vids.indexOf(x)); } }, tb,
        h('span', { class: 'grow' }, h('b', { dir: 'auto' }, x.name), x.folder ? null : h('small', { class: 'src' }, [x.size ? formatBytes(x.size) : '', x.mtime ? new Date(x.mtime).toLocaleDateString() : ''].filter(Boolean).join(' · '))), x.folder ? icon('chevronRight') : null);
    }) : [h('p', { class: 'empty small' }, t('videosNone'))]));
  };
  out.append(h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), up), h('b', { class: 'grow', dir: 'auto' }, c.name), h('small', { class: 'src', dir: 'ltr' }, here), netOptionsButton(draw)), list);
  try {
    const r = await m.listRemote(m.remotePath(id, here));
    items = r.entries.map((e) => ({ name: e.name, path: m.parseRemote(e.path).path, folder: e.dir, size: e.size, mtime: e.mtime, video: !e.dir && VIDEO_RE.test(e.name) })).filter((x) => x.folder || x.video);
    states.set(id, 'online'); draw();
  } catch (e) { states.set(id, 'offline'); list.replaceChildren(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); }
}
async function streamUrl(id: string, path: string): Promise<string> { const p = splug(); if (!p?.remoteStreamUrl) return ''; try { return (await p.remoteStreamUrl({ id, path })).url; } catch { return ''; } }
/** A connection's video streamed (not copied): mpv reads it from the phone's local stream, seeking as it goes; the
 *  folder's other videos as the playlist. */
async function playConn(id: string, vids: RE[], i: number): Promise<void> {
  if (!splug()?.remoteStreamUrl) { toast(t('netNoStream'), 'error'); return; }
  const near = vids.slice(Math.max(0, i - 30), i + 30);
  const playlist = (await Promise.all(near.map(async (x) => ({ url: await streamUrl(id, x.path), name: x.name })))).filter((x) => x.url);
  const url = await streamUrl(id, vids[i].path); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  const { openPlayer } = await import('./player'); await openPlayer(url, vids[i].name, { playlist: playlist.length > 1 ? playlist : undefined });
}
