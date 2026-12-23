// The Videos page's Playlists tab and «Play a link» (the lists themselves: video/playlists.ts). The tab: the two lists
// kept by themselves (Recently added — the phone's newest videos —, Most played), the person's own lists and the M3U
// lists, each with its picture and count; a list opened: Play, Resume (from the item last played), its items dragged
// into order (the person's own), renamed, a picture chosen, deleted (Undo), an M3U list refreshed from its address.
// «Add to playlist» from a video's menu. «Play a link»: an address checked as it is typed, pasted, played in the
// app's player (mpv), and the links played lately, one tap away.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { menuCards } from './menuCards';
import { emptyPlace, type WayOn } from '../ui/emptyPlace';
import { offerUndo } from '../ui/undo';
import { t, localDigits } from '../i18n';
import { navigate, back } from '../router';
import { ktPlugin } from '../native';
import { pk } from '../library/profiles';
import { isVideoHost } from '../video/ytdlp';
import * as P from '../video/playlists';
import * as Big from '../video/bigLists';
import type { PlItem, Playlist } from '../video/playlists';

type Vid = { id: number; path: string; name: string; folder: string; duration: number; size: number; width: number; height: number; mtime: number };
type Mem = Record<string, { pos: number; duration: number; watched?: boolean; at: number; plays?: number }>;
const memory = (): Mem => { try { return JSON.parse(localStorage.getItem(pk('kt.player.memory')) ?? '{}') as Mem; } catch { return {}; } };
const plug = () => ktPlugin() as unknown as { mediaAccess?(o: { ask?: boolean }): Promise<{ granted: boolean; partial?: boolean }>; mediaVideos?(): Promise<{ videos: Vid[] }>; videoThumb?(o: { id: number; path?: string; mtime?: number; size?: number }): Promise<{ url: string }> } | null;
const AUTO_RECENT = 'auto:recent'; const AUTO_MOST = 'auto:most'; const AUTO_FAV = 'auto:fav';
/** A key's name: an address's last part decoded (a bad «%» kept as it is); a file's path is not percent-encoded. */
const nameOf = (k: string): string => {
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(k)) return k.split(/[\\/]/).pop() || k;
  const x = k.split('?')[0].split('/').pop() ?? ''; try { return decodeURIComponent(x) || k; } catch { return x || k; }
};

/* ---------- playing ---------- */
async function urlOfItem(x: PlItem): Promise<string> {
  if (x.path) { const { localFileUrl } = await import('../player/files'); return (await localFileUrl(x.path)) ?? ''; }
  return x.url ?? '';
}
/** `items` from `i` on (the ones around it as the player's list); `listId`: the list it was started from. */
export async function playItems(items: PlItem[], i: number, listId?: string): Promise<void> {
  const x = items[i]; if (!x) return;
  const url = await urlOfItem(x); if (!url) { toast(t('playerCantPlay'), 'error'); return; }
  if (listId && !listId.startsWith('auto:')) P.markPlayed(listId, P.itemKey(x));
  const near = items.slice(Math.max(0, i - 50), i + 50);
  const playlist = (await Promise.all(near.map(async (y) => ({ url: await urlOfItem(y).catch(() => ''), name: y.name, ...(y.path ? { localPath: y.path } : {}) })))).filter((y) => y.url);
  const { openPlayer } = await import('./player');
  await openPlayer(url, x.name, { ...(x.path ? { localPath: x.path } : {}), playlist: playlist.length > 1 ? playlist : undefined });
}

/* ---------- the pictures ---------- */
function pic(x: { path?: string; logo?: string; cover?: string }, phone: Map<string, Vid>, fallback = 'film'): HTMLElement {
  const box = h('span', { class: 'video-thumb' }, icon(fallback));
  const src = x.cover ?? x.logo;
  if (src) { void import('../ui/thumbs').then((m) => m.placeImg(box, src)); return box; }
  const v = x.path ? phone.get(x.path) : undefined; const p = plug();
  if (v && p?.videoThumb) void import('../ui/thumbs').then((m) => m.lazyThumb(box, `v:${v.id}:${v.mtime}:${v.size}`, async () => (await p.videoThumb!({ id: v.id, path: v.path, mtime: v.mtime, size: v.size })).url || null, (u) => m.placeImg(box, u)));
  return box;
}
/** The phone's videos (Android's index), when it may be read — for Recently added and the pictures. */
async function phoneVideos(): Promise<Vid[]> {
  const p = plug(); if (!p?.mediaVideos) return [];
  const acc = await p.mediaAccess?.({}).catch(() => null); if (!acc?.granted && !acc?.partial) return [];
  try { return (await p.mediaVideos()).videos; } catch { return []; }
}
const asItem = (v: Vid): PlItem => ({ path: v.path, name: v.name, duration: v.duration / 1000, added: v.mtime });

/* ---------- the tab ---------- */
export async function playlistsTab(out: HTMLElement, id: string | undefined, offs: (() => void)[]): Promise<void> {
  const vids = await phoneVideos(); const phone = new Map(vids.map((v) => [v.path, v]));
  const draw = () => { if (!out.isConnected && out.childElementCount) { off(); return; } out.replaceChildren(...(id ? detail(id, vids, phone) : home(vids, phone))); };
  const off = P.onPlaylistsChange(draw); offs.push(off);
  draw();
}

function home(vids: Vid[], phone: Map<string, Vid>): HTMLElement[] {
  const on = P.autoOn(); const mem = memory(); const most = P.mostPlayed(mem);
  const row = (key: string, name: string, sub: string, thumb: HTMLElement, more?: HTMLElement) => h('div', { class: 'video-folder pl-row', 'data-pl': key }, thumb,
    h('button', { type: 'button', class: 'grow plain', onclick: () => navigate(`/videos?tab=playlists&p=${encodeURIComponent(key)}`) }, h('b', { dir: 'auto' }, name), h('small', { class: 'src' }, sub)), more ?? icon('chevronRight'));
  const autos = [
    ...(on.recent && vids.length ? [row(AUTO_RECENT, t('plRecentlyAdded'), t('plVideoCount', { n: localDigits(Math.min(100, vids.length)) }), pic({ path: P.recentlyAdded(vids, 1)[0]?.path }, phone, 'clock'))] : []),
    ...(on.most && most.length ? [row(AUTO_MOST, t('plMostPlayed'), t('plVideoCount', { n: localDigits(most.length) }), pic({ path: most[0] }, phone, 'chart'))] : []),
    ...((favs) => (favs.length ? [row(AUTO_FAV, t('m3uFavChannels'), t('m3uChannels', { n: localDigits(favs.length) }), pic({ logo: favs[0].logo }, phone, 'star'))] : []))(Big.favourites()),
  ];
  const mine = P.playlists(); const make = () => nameSheet(t('plNew'), '', (n) => { const p = P.createPlaylist(n); toast(t('plCreated', { name: p.name })); });
  // (Nothing at all: the way on in the middle; a kept list switched off can still be asked for.)
  if (!mine.length && !autos.length) return [emptyPlace('list', t('videosPlaylists'), t('plNone'), ['plus', t('plNew'), make], ['link', t('plAddM3u'), () => m3uSheet()], ...(on.recent && on.most ? [] : [['settings', t('plAutoChoose'), () => autoSheet()] as WayOn]))];
  const list = h('div', { class: 'videos-list' },
    ...(autos.length ? [h('p', { class: 'pl-head' }, t('plAuto')), ...autos] : []),
    h('p', { class: 'pl-head' }, t('plMine')),
    ...(mine.length ? mine.map((p) => row(p.id, p.name, [p.kind === 'm3u' ? 'M3U' : '', t('plVideoCount', { n: localDigits(Big.countOf(p)) })].filter(Boolean).join(' · '), pic({ cover: p.cover, path: p.items[0]?.path, logo: p.items[0]?.logo }, phone, p.kind === 'm3u' ? 'list' : 'film'),
      iconButton('more', t('more'), (e) => listMenu(p, e)))) : [h('p', { class: 'empty small' }, t('plNone'))]));
  return [h('p', { class: 'hint' }, t('plHint')), list,
    h('div', { class: 'row-actions pl-actions' },
      h('button', { type: 'button', class: 'btn text small', onclick: () => autoSheet() }, icon('settings'), t('plAutoChoose')),
      h('button', { type: 'button', class: 'btn tonal', onclick: () => m3uSheet() }, icon('list'), t('plAddM3u')),
      h('button', { type: 'button', class: 'btn primary', onclick: make }, icon('plus'), t('plNew')))];
}

function detail(id: string, vids: Vid[], phone: Map<string, Vid>): HTMLElement[] {
  const crumb = (name: string, ...tail: (HTMLElement | null)[]) => h('div', { class: 'row videos-crumb' }, iconButton('back', t('back'), () => back('/videos?tab=playlists')), h('b', { class: 'grow', dir: 'auto' }, name), ...tail);
  // (The two kept by themselves: their videos, newest or most played first; nothing to edit.)
  if (id === AUTO_RECENT || id === AUTO_MOST) {
    const mem = memory(); const items = id === AUTO_RECENT ? P.recentlyAdded(vids).map(asItem) : P.mostPlayed(mem).map((k) => { const v = phone.get(k); return v ? asItem(v) : { ...(/^https?:|^[a-z]+:\/\//i.test(k) ? { url: k } : { path: k }), name: nameOf(k), added: mem[k].at }; });
    const list = h('div', { class: 'videos-list' }, ...(items.length ? items.map((x, i) => itemRow(x, i, items, id, phone, mem)) : [h('p', { class: 'empty small' }, t('plEmpty'))]));
    return [crumb(id === AUTO_RECENT ? t('plRecentlyAdded') : t('plMostPlayed')), playBar(items, id, -1), list];
  }
  if (id === AUTO_FAV) { const box = h('div'); openM3u(box, { id, name: t('m3uFavChannels') }, async () => Big.favourites(), phone); return [crumb(t('m3uFavChannels')), box]; }
  const p = P.playlistOf(id); if (!p) { setTimeout(() => navigate('/videos?tab=playlists', true)); return []; }
  const mem = memory(); const at = P.resumeIndex(p, mem);
  const head = h('div', { class: 'pl-detail-head' }, pic({ cover: p.cover, path: p.items[0]?.path, logo: p.items[0]?.logo }, phone, p.kind === 'm3u' ? 'list' : 'film'),
    h('span', { class: 'grow' }, h('b', { dir: 'auto' }, p.name), h('small', { class: 'src' }, [p.kind === 'm3u' ? 'M3U' : '', t('plVideoCount', { n: localDigits(Big.countOf(p)) }), at >= 0 ? t('plLastPlayed', { name: p.items[at].name }) : ''].filter(Boolean).join(' · '))));
  const more = iconButton('more', t('more'), (e) => listMenu(p, e));
  if (!p.items.length) return [crumb(p.name, more), head, h('p', { class: 'empty small' }, p.kind === 'm3u' ? t('plEmpty') : t('plEmptyMine'))];
  // (An M3U list: views/m3uList.ts — its groups, a search, the favourites, however many channels.)
  if (p.kind === 'm3u') {
    const box = h('div'); openM3u(box, p, () => Big.itemsHere(p), phone, () => refreshM3u(p)); return [crumb(p.name, more), head, box];
  }
  // (The person's own: dragged into order by the handle, or Alt+↑/↓, or its arrows — ui/reorder.ts.)
  const holder = h('div', { class: 'pl-items' });
  void import('../ui/reorder').then(({ reorderList }) => {
    const ro = reorderList({ listClass: 'q-list', rowClass: 'q-row pl-item', moveLabel: (n) => t('homeRowMove', { name: `⁨${n}⁩` }), move: (key, to) => { const from = p.items.findIndex((x) => P.itemKey(x) === key); if (from >= 0) P.moveItem(p.id, from, to); } });
    ro.set(p.items.map((x, i) => {
      const m = mem[P.itemKey(x)]; const f = m?.watched ? 1 : m?.duration ? Math.min(1, m.pos / m.duration) : 0;
      const del = iconButton('close', t('plRemoveItem'), () => { const was = P.playlistOf(p.id); P.removeFromPlaylist(p.id, P.itemKey(x)); if (was) offerUndo(t('plItemRemoved', { name: x.name }), () => P.restorePlaylist(was, P.playlists().findIndex((y) => y.id === p.id))); }); del.classList.add('q-del');
      return { key: P.itemKey(x), label: x.name,
        body: [h('span', { class: 'q-pos', dir: 'ltr' }, localDigits(i + 1)),
          h('button', { type: 'button', class: 'q-text grow plain pl-play', onclick: () => void playItems(p.items, i, p.id) }, h('span', { class: 'q-name', dir: 'auto' }, x.name), h('small', { class: 'src q-sub' }, [i === at ? t('plResumeHere') : '', m?.watched ? t('videosWatched') : f > 0 ? `${Math.round(f * 100)}%` : ''].filter(Boolean).join(' · ') || (x.path ? x.path.replace(/[\\/][^\\/]*$/, '').split(/[\\/]/).pop() ?? '' : x.url ?? '')))],
        tail: [del] };
    }));
    for (const r of Array.from(ro.el.querySelectorAll<HTMLElement>('.q-row'))) r.classList.toggle('on', r.dataset.k === (at >= 0 ? P.itemKey(p.items[at]) : ''));
    holder.replaceChildren(ro.el);
  });
  return [crumb(p.name, more), head, playBar(p.items, p.id, at), holder];
}

function openM3u(box: HTMLElement, p: Pick<Playlist, 'id' | 'name' | 'src' | 'last' | 'lastAt'>, get: () => Promise<PlItem[] | null>, phone: Map<string, Vid>, refresh?: () => Promise<void>): void {
  const mem = memory(); const seen = (x: PlItem) => { const m = mem[P.itemKey(x)]; return { f: m?.watched ? 1 : m?.duration ? Math.min(1, m.pos / m.duration) : 0, done: !!m?.watched }; };
  // (Redrawn while it is open — an item played, its picture changed —: the place in the list is kept.)
  let sc: HTMLElement | null = document.querySelector<HTMLElement>('.m3u-list'); if (sc?.dataset.list !== p.id) sc = null; while (sc && !(sc.scrollTop > 0)) sc = sc.parentElement; const top = sc?.scrollTop ?? 0;
  void import('./m3uList').then((M) => M.m3uDetail(box, p, get, { drawn: () => { if (sc) sc.scrollTop = top; }, pic: (x) => pic(x, phone, 'tv'), play: playItems, bar: playBar, seen, resumeAt: (items) => P.resumeIndex({ ...p, items } as Playlist, mem), ...(p.src && /^https?:\/\//i.test(p.src) ? { refresh } : {}), live: () => box.isConnected || !box.childElementCount }));
}
function playBar(items: PlItem[], id: string, at: number): HTMLElement {
  return h('div', { class: 'row-actions pl-play-bar' },
    h('button', { type: 'button', class: 'btn primary', disabled: !items.length, onclick: () => void playItems(items, 0, id) }, icon('play'), t('plPlayAll')),
    at > 0 ? h('button', { type: 'button', class: 'btn tonal pl-resume', onclick: () => void playItems(items, at, id) }, icon('history'), t('plResume')) : null,
    items.length > 1 ? h('button', { type: 'button', class: 'btn tonal', onclick: () => { const xs = [...items].sort(() => Math.random() - 0.5); void playItems(xs, 0, id); } }, icon('shuffle'), t('plShuffle')) : null);
}

function itemRow(x: PlItem, i: number, items: PlItem[], listId: string, phone: Map<string, Vid>, mem: Mem): HTMLElement {
  const m = mem[P.itemKey(x)]; const f = m?.watched ? 1 : m?.duration ? Math.min(1, m.pos / m.duration) : 0;
  const tb = pic(x, phone, x.url ? 'globe' : 'film'); if (f > 0) tb.append(h('i', { class: 'video-prog', style: { width: `${f * 100}%` } }));
  return h('button', { type: 'button', class: 'video-row' + (m?.watched ? ' seen' : ''), onclick: () => void playItems(items, i, listId) }, tb,
    h('span', { class: 'grow' }, h('b', { dir: 'auto' }, x.name), h('small', { class: 'src', dir: 'auto' }, [x.group ?? '', listId === AUTO_MOST && m?.plays ? t('plPlays', { n: localDigits(m.plays) }) : ''].filter(Boolean).join(' · '))));
}

/* ---------- sheets ---------- */
function nameSheet(title: string, value: string, done: (name: string) => void): void {
  const sh = openSheet(title, t('cancel'));
  const input = h('input', { type: 'text', dir: 'auto', value, maxlength: '120', placeholder: t('plNameHint') }) as HTMLInputElement;
  const go = () => { const n = input.value.trim(); if (!n) { input.focus(); return; } sh.close(); done(n); };
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('plName')), input));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: go }, icon('check'), t('save')));
  setTimeout(() => input.focus(), 60);
}

function listMenu(p: Playlist, at?: Event): void {
  const sh = openSheet(p.name, t('close'), { at });
  const M = menuCards(sh); const { row } = M.card(), last = M.card();
  const coverIn = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const f = coverIn.files?.[0]; if (f) void smallCover(f).then((u) => { if (u) P.setCover(p.id, u); else toast(t('plCoverFailed'), 'error'); }); } }) as HTMLInputElement;
  sh.body.append(coverIn);
  row('play', t('plPlayAll'), () => void Big.itemsOf(p).then((xs) => playItems(xs, 0, p.id)));
  row('pen', t('plRename'), () => nameSheet(t('plRename'), p.name, (n) => P.renamePlaylist(p.id, n)));
  row('images', t('plCover'), () => coverIn.click(), { keep: true });
  if (p.cover) row('close', t('plCoverRemove'), () => P.setCover(p.id, undefined));
  if (p.kind === 'm3u' && p.src && /^https?:\/\//i.test(p.src)) row('refresh', t('plRefresh'), () => void refreshM3u(p));
  last.row('trash', t('delete'), () => {
      const at2 = P.playlists().findIndex((x) => x.id === p.id); P.deletePlaylist(p.id);
      if (location.hash.includes(encodeURIComponent(p.id))) navigate('/videos?tab=playlists', true);
      offerUndo(t('plDeleted', { name: p.name }), () => P.restorePlaylist(p, at2), () => P.deletePlaylist(p.id), p.big ? { commit: () => void Big.dropItems(p.id) } : {});
  }, { danger: true });
}
/** A chosen picture made small (320 px on its short side, a JPEG): the lists are kept in the app's storage. */
function smallCover(f: File): Promise<string | null> {
  return new Promise((res) => {
    const u = URL.createObjectURL(f); const im = new Image();
    im.onload = () => { const k = Math.min(1, 320 / Math.max(1, Math.min(im.naturalWidth, im.naturalHeight))); const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k); c.getContext('2d')?.drawImage(im, 0, 0, c.width, c.height); URL.revokeObjectURL(u); try { res(c.toDataURL('image/jpeg', 0.8)); } catch { res(null); } };
    im.onerror = () => { URL.revokeObjectURL(u); res(null); }; im.src = u;
  });
}

function autoSheet(): void {
  const sh = openSheet(t('plAutoChoose'), t('close')); const on = P.autoOn();
  const sw = (label: string, hint: string, v: boolean, set: (x: boolean) => void) => { const c = h('input', { type: 'checkbox', role: 'switch', checked: v, onchange: () => set(c.checked) }) as HTMLInputElement; return h('label', { class: 'row switch-row' }, h('span', null, label, h('small', { class: 'src' }, hint)), c); };
  sh.body.append(sw(t('plRecentlyAdded'), t('plRecentlyAddedHint'), on.recent, (x) => P.setAutoOn({ recent: x })), sw(t('plMostPlayed'), t('plMostPlayedHint'), on.most, (x) => P.setAutoOn({ most: x })));
}

/** «Add to playlist»: one of the person's lists, or a new one. `done`: once they are in it (a sheet only closed calls nothing). */
export function addToPlaylistSheet(items: PlItem[], at?: Event, done?: () => void): void {
  const sh = openSheet(t('plAddTo'), t('close'), { at });
  const mine = P.playlists().filter((p) => p.kind === 'user');
  const put = (p: Playlist) => { const n = P.addToPlaylist(p.id, items); toast(t(P.addedSay(n, items.length), { name: p.name, n: localDigits(n), m: localDigits(items.length - n), of: localDigits(items.length) })); done?.(); };
  sh.body.append(h('div', { class: 'dest-list' },
    ...mine.map((p) => h('button', { type: 'button', class: 'dest-row pl-add-row', onclick: () => { sh.close(); put(p); } }, icon('list'), h('span', { class: 'grow', dir: 'auto' }, p.name), h('small', { class: 'src' }, localDigits(p.items.length)))),
    h('button', { type: 'button', class: 'dest-row pl-new-row', onclick: () => { sh.close(); nameSheet(t('plNew'), '', (n) => { const p = P.createPlaylist(n); put(p); }); } }, icon('plus'), h('span', { class: 'grow' }, t('plNew')))));
}

/** An M3U list from an address or a file. */
function m3uSheet(): void {
  const sh = openSheet(t('plAddM3u'), t('cancel'));
  const url = h('input', { type: 'url', dir: 'ltr', placeholder: 'https://example.com/list.m3u8', autocapitalize: 'off', spellcheck: 'false' }) as HTMLInputElement;
  const status = h('p', { class: 'src', 'aria-live': 'polite' });
  const file = h('input', { type: 'file', accept: '.m3u,.m3u8,audio/x-mpegurl,application/vnd.apple.mpegurl,application/x-mpegurl', hidden: true, onchange: async () => { const f = file.files?.[0]; if (!f) return; take(await f.text(), f.name); } }) as HTMLInputElement;
  const take = async (text: string, src: string) => {
    const { parseM3u } = await import('../video/m3u'); const r = parseM3u(text, src);
    if (!r.ok) { status.textContent = t(r.error === 'hls' ? 'plM3uHls' : 'plM3uNone'); if (r.error === 'hls' && /^https?:/i.test(src)) { sh.close(); void playLink(src); } return; }
    // (No room for a long one: said, nothing half made.)
    let p: Playlist; try { p = await Big.createList(r.name, P.fromM3u(r.items), src); } catch (e) { status.textContent = String((e as Error).message ?? e); return; } sh.close(); toast(t('plCreated', { name: p.name })); navigate(`/videos?tab=playlists&p=${encodeURIComponent(p.id)}`);
  };
  sh.body.append(h('label', { class: 'field' }, h('span', null, t('plM3uUrl')), url), status, file);
  sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => file.click() }, icon('file'), t('plM3uFile')),
    h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      const u = url.value.trim(); if (!/^https?:\/\//i.test(u)) { status.textContent = t('invalidLink'); return; }
      status.textContent = t('checking'); const text = await fetchText(u); if (text === null) { status.textContent = t('plM3uFailed'); return; } await take(text, u);
    } }, icon('check'), t('plM3uRead')));
}
async function fetchText(u: string): Promise<string | null> { const { request } = await import('../http'); try { const r = await request(u, { timeoutMs: 20000, maxBytes: 24 << 20 }); return r.status >= 200 && r.status < 300 ? r.body : null; } catch { return null; } }
async function refreshM3u(p: Playlist): Promise<void> {
  const text = await fetchText(p.src!); const { parseM3u } = await import('../video/m3u'); const r = text === null ? null : parseM3u(text, p.src);
  if (!r?.ok) { toast(t('plM3uFailed'), 'error'); return; }
  try { const n = await Big.replaceItems(p, P.fromM3u(r.items)); toast(t('plRefreshed', { n: localDigits(n) })); } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
}

/* ---------- «Play a link» ---------- */
const linkKind = (u: string) => P.linkKind(u, isVideoHost);
async function playLink(u: string): Promise<void> {
  // (A video site's page is never played, only downloaded: the owner's rule.)
  if (linkKind(u) === 'page') { const { addSheet } = await import('./add'); addSheet(u, { video: true }); return; }
  P.pushLink(u);
  const { openPlayer } = await import('./player'); await openPlayer(u, P.linkName(u));
}
export function playLinkSheet(): void {
  const sh = openSheet(t('plLink'), t('close'));
  const input = h('input', { type: 'url', dir: 'ltr', class: 'pl-link-in', placeholder: 'https://… · rtsp://… · .m3u8', autocapitalize: 'off', spellcheck: 'false', 'aria-label': t('plLinkUrl') }) as HTMLInputElement;
  const mark = h('span', { class: 'pl-link-mark', role: 'img' });
  const go = h('button', { type: 'button', class: 'btn primary', disabled: true, onclick: () => { const u = input.value.trim(); if (!P.linkValid(u)) return; sh.close(); void playLink(u); } }) as HTMLButtonElement;
  const note = h('small', { class: 'src pl-link-note', 'aria-live': 'polite' });
  const check = () => {
    const u = input.value.trim(); const kind = u ? linkKind(u) : null; const ok = kind === 'play', page = kind === 'page', bad = kind === 'bad';
    go.disabled = !ok && !page; go.replaceChildren(icon(page ? 'download' : 'play'), t(page ? 'addStart' : 'play'));
    mark.replaceChildren(ok || bad ? icon(ok ? 'check' : 'alert') : h('span')); mark.className = 'pl-link-mark' + (ok ? ' ok' : bad ? ' bad' : ''); mark.setAttribute('aria-label', ok ? t('plLinkOk') : bad ? t('plLinkBad') : '');
    note.textContent = bad ? t('plLinkBad') : page ? t('plLinkPage') : ''; note.classList.toggle('page', page);
  };
  check();
  input.addEventListener('input', check); input.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
  const paste = h('button', { type: 'button', class: 'btn text small pl-paste', onclick: async () => { try { const x = (await navigator.clipboard.readText()).trim(); if (x) { input.value = x; check(); } } catch { input.focus(); } } }, icon('paste'), t('paste'));
  const recent = h('div', { class: 'dest-list pl-recent' });
  const drawRecent = () => {
    const ls = P.recentLinks();
    recent.replaceChildren(...(ls.length ? [h('div', { class: 'row pl-recent-head' }, h('b', { class: 'grow' }, t('plRecentLinks')), h('button', { type: 'button', class: 'btn text small danger', onclick: () => { const was = ls; P.clearLinks(); drawRecent(); offerUndo(t('plLinksCleared'), () => { [...was].reverse().forEach(P.pushLink); drawRecent(); }); } }, t('plClearAll'))),
      ...ls.map((u) => h('div', { class: 'dest-row pl-recent-row' }, icon(linkKind(u) === 'page' ? 'download' : 'link'), h('button', { type: 'button', class: 'grow plain', dir: 'ltr', onclick: () => { sh.close(); void playLink(u); } }, h('span', { class: 'name' }, P.linkName(u)), h('small', { class: 'src' }, u)),
        iconButton('close', t('plLinkForget'), () => { P.removeLink(u); drawRecent(); })))] : [h('p', { class: 'hint' }, t('plLinkHint'))]));
  };
  drawRecent();
  sh.body.append(h('div', { class: 'pl-link-box' }, input, mark), h('div', { class: 'row pl-link-tools' }, note, paste), recent);
  sh.actions.append(go);
  setTimeout(() => input.focus(), 60);
}

