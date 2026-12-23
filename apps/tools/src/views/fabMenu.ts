// The + button's menu, the way Prism and the other download managers do it: the ways to add something, one tap
// each — a link or magnet, whatever is on the clipboard, a .torrent file, a video page (yt-dlp: ready, or where to
// get it), and the links of a page. Opens from the floating button on a phone and the rail's button on a computer.
import { canBrowse } from '../browser';
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { offerUndo } from '../ui/undo';
import { getEngine, parseSources } from '../engine';
import { canInstallApps, installSheet } from './apk';
import { isIos } from './ipa';
import { videoEnabled, videoSupported, videoVersion } from '../video/ytdlp';
import { getSettings, updateSettings } from '../settings';
import { navigate } from '../router';
import { clipboardText } from '../native';
import { pushLayer } from '../ui/backstack';
/** The add sheet, loaded on the first tap that opens it (it and the video panel are not on the first screen). */
const addSheet = (...a: Parameters<typeof import('./add').addSheet>): void => { void import('./add').then((m) => m.addSheet(...a)); };

let open: HTMLElement | null = null;

/** The open menu's own closing (the button tapped again closes the menu it opened, not a new one's). */
let closeOpen: (() => void) | null = null;
export function fabMenu(anchor: HTMLElement): void {
  if (open) { const up = open.isConnected; closeOpen?.(); if (up) return; }
  let shut: (() => void) | null = null; let unBack: (() => void) | null = null; const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const eng = getEngine(); const installer = canInstallApps() ? { installSheet } : null;
  const item = (ic: string, label: string, sub: string | null, run: () => void) => h('button', { type: 'button', class: 'fab-item', role: 'menuitem', 'data-act': ic, onclick: () => { close(); run(); } }, h('span', { class: 'fab-item-label' }, h('b', null, label), sub ? h('small', null, sub) : null), h('span', { class: 'fab-item-ic' }, icon(ic)));
  const ytdlp = h('small', { class: 'fab-state' + (videoEnabled() ? '' : ' off') }, videoEnabled() ? t('videoYtdlpChecking') : videoSupported() ? t('videoYtdlpMissing') : t('videoYtdlpNotHere'));
  const videoItem = item('film', t('fabVideo'), null, () => void videoEntry());
  videoItem.querySelector('.fab-item-label')!.append(ytdlp);
  const menu = h('div', { class: 'fab-menu', role: 'menu', 'aria-label': t('addDownload') },
    item('link', t('fabLink'), t('fabLinkHint'), () => addSheet()),
    item('copy', t('fabClipboard'), null, () => void fromClipboard()),
    ...(eng.can.torrents ? [item('file', t('pickTorrentFile'), null, () => addSheet('', { pickTorrent: true }))] : []),
    videoItem,
    item('search', t('grabTitle'), t('fabGrabHint'), () => void import('../downloads/prism').then((m) => m.grabberSheet(''))),
    item('list', t('manifestTitle'), t('manifestFabHint'), () => void import('./manifest').then((m) => m.manifestSheet())),
    item('puzzle', t('hfTitle'), t('fabModelHint'), () => void import('./models').then((m) => m.modelsSheet())),
    ...(getSettings().addons.includes('courses') ? [item('books', t('coursesTitle'), t('coursesFabHint'), () => navigate('/courses'))] : []),
    ...(canBrowse() ? [item('globe', t('browseTitle'), t('browseHint'), () => void import('./browse').then((m) => m.browseSheet()))] : []),
    // (An app from the phone: an APK, a bundle, or an archive with one inside — the installer reads it.)
    // (On an iPhone or iPad: an iOS app — an IPA — looked into and handed to SideStore, AltStore or TrollStore.)
    ...(!installer && isIos() ? [item('apps', t('installIosApp'), t('installIosAppHint'), () => void import('./ipa').then((m) => m.pickIpa()))] : []),
    ...(installer ? [item('apps', t('installAnApp'), t('installAnAppHint'), () => void (async () => { const { pickFiles } = await import('../archives'); const [f] = (await pickFiles(false).catch(() => [] as string[])) ?? []; if (f) await installer.installSheet(f); })())] : []));
  // (The menu as the reader wants it: entries left out, the rest in their order; «Edit this menu» last.)
  const every = [...menu.children] as HTMLElement[]; const S = getSettings(); const hid = new Set(S.fabHidden ?? []); const ord = S.fabOrder ?? [];
  const rank = (el: HTMLElement) => { const i = ord.indexOf(el.dataset.act ?? ''); return i < 0 ? 100 + every.indexOf(el) : i; };
  menu.replaceChildren(...every.filter((el) => !hid.has(el.dataset.act ?? '')).sort((x, y) => rank(x) - rank(y)),
    h('button', { type: 'button', class: 'fab-item fab-edit', role: 'menuitem', onclick: () => { close(); editMenu(every); } }, h('span', { class: 'fab-item-ic' }, icon('pencil')), h('span', { class: 'fab-item-label' }, t('fabEdit'))));
  if (videoEnabled()) void videoVersion().then((v) => { ytdlp.textContent = v ? t('videoYtdlpReady', { v }) : t('videoYtdlpFirstUse'); });
  // (A phone: a sheet; closed any way, the + opens a new one.)
  if (!document.documentElement.classList.contains('pc')) { const sh = addTiles(menu, close); shut = sh.close; open = sh.el; closeOpen = close; anchor.setAttribute('aria-expanded', 'true'); return; }
  const scrim = h('div', { class: 'fab-scrim', onclick: close });
  open = h('div', { class: 'fab-menu-wrap' }, scrim, menu);
  document.body.append(open); anchor.classList.add('open'); anchor.setAttribute('aria-expanded', 'true');
  window.addEventListener('keydown', onKey); closeOpen = close;
  // (Back closes the menu, as Escape and a tap outside do.)
  unBack = pushLayer({ kind: 'menu', name: 'add menu', back: () => { close(); return true; } });
  // (Too tall: the hints go, as on a short screen; still too tall, the top item is a whole one, never cut in half.)
  const over = () => menu.scrollHeight > menu.clientHeight + 1;
  if (over()) menu.classList.add('tight');
  menu.scrollTop = menu.scrollHeight;
  if (over()) { const st = menu.scrollTop; const cut = ([...menu.children] as HTMLElement[]).find((c) => c.offsetTop + c.offsetHeight > st); if (cut && cut.offsetTop < st) menu.scrollTop = cut.offsetTop - 6; }
  const fade = () => menu.classList.toggle('more-up', menu.scrollTop > 1); fade(); menu.addEventListener('scroll', fade, { passive: true });
  // (It hangs under the button of a computer: its first entry is the nearest.)
  (menu.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true });
  function close() { const s = shut; shut = null; s?.(); unBack?.(); unBack = null; open?.remove(); open = null; closeOpen = null; anchor.classList.remove('open'); anchor.setAttribute('aria-expanded', 'false'); window.removeEventListener('keydown', onKey); }
}
/** A phone: the same ways as a sheet — a link's place on top with the clipboard beside it, the rest as tiles, the
 *  menu's own editing at the end. */
function addTiles(menu: HTMLElement, onClose: () => void): { el: HTMLElement; close: () => void } {
  const sh = openSheet(t('addDownload'), t('close'), { onClose }); sh.el.classList.add('add-ways'); const ways = [...menu.children] as HTMLElement[];
  const take = (act: string) => { const i = ways.findIndex((x) => x.dataset.act === act); return i < 0 ? null : ways.splice(i, 1)[0]; };
  const edit = ways.pop()!; const link = take('link'), paste = take('copy');
  if (link) link.querySelector('.fab-item-label')!.replaceChildren(t('fabPasteHere'));
  menu.className = 'fab-menu as-sheet'; menu.replaceChildren(...(link || paste ? [h('div', { class: 'add-line' }, link, paste)] : []), h('div', { class: 'tiles' }, ...ways), edit);
  sh.body.append(menu); return sh;
}
async function fromClipboard(): Promise<void> {
  const text = await clipboardText();
  if (!text || !parseSources(text).length) { toast(t('nothingToPaste'), 'error'); addSheet(); return; }
  addSheet(text);
}
/** A video page: straight to the Add sheet when yt-dlp is here; otherwise what to do — install it now, or see it
 *  in Settings → Add-ons. */
async function videoEntry(): Promise<void> {
  if (videoEnabled()) { addSheet('', { video: true }); return; }
  if (!videoSupported()) { toast(t('videoYtdlpNotHereLong'), 'error', 6000); return; }
  const { needAddon } = await import('../addons/need');
  if (await needAddon('video', t('addonWhyVideo'))) addSheet('', { video: true });
}

/** «Edit this menu»: each way of adding on the menu or not, and in what order. */
function editMenu(every: HTMLElement[]): void {
  void import('../ui/dom').then(({ openSheet, iconButton }) => {
    const sh = openSheet(t('fabEdit'), t('close')); const list = h('div', { class: 'dest-list' });
    const entries = every.map((el) => ({ id: el.dataset.act ?? '', ic: el.dataset.act ?? 'plus', label: (el.querySelector('.fab-item-label')?.firstChild?.textContent ?? '').trim() }));
    const draw = () => {
      const S = getSettings(); const ord = S.fabOrder ?? []; const hid = new Set(S.fabHidden ?? []);
      const rank = (id: string) => { const i = ord.indexOf(id); return i < 0 ? 100 + entries.findIndex((e) => e.id === id) : i; };
      const sorted = [...entries].sort((a, b) => rank(a.id) - rank(b.id)); const ids = sorted.map((e) => e.id);
      const move = (i: number, d: number) => { const j = i + d; if (j < 0 || j >= ids.length) return; const n = [...ids]; [n[i], n[j]] = [n[j], n[i]]; updateSettings({ fabOrder: n }); draw(); };
      list.replaceChildren(...sorted.map((e, i) => h('div', { class: 'dest-row' + (hid.has(e.id) ? '' : ' on') },
        h('input', { type: 'checkbox', role: 'switch', checked: !hid.has(e.id), 'aria-label': e.label, onchange: (ev: Event) => { const on = (ev.target as HTMLInputElement).checked; const hs = new Set(getSettings().fabHidden ?? []); if (on) hs.delete(e.id); else hs.add(e.id); updateSettings({ fabHidden: [...hs], fabOrder: ids }); draw(); } }),
        icon(e.ic), h('span', { class: 'grow', dir: 'auto' }, e.label), iconButton('arrowUp', t('moveUp'), () => move(i, -1)), iconButton('arrowDown', t('moveDown'), () => move(i, 1)))));
    };
    sh.body.append(h('p', { class: 'hint' }, t('fabEditHint')), list);
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { /* (undo-redo) */ const s0 = getSettings(); const was = { fabOrder: [...(s0.fabOrder ?? [])], fabHidden: [...(s0.fabHidden ?? [])] }; const reset = () => { updateSettings({ fabOrder: [], fabHidden: [] }); draw(); }; reset(); offerUndo(t('fabReset'), () => { updateSettings({ fabOrder: [...was.fabOrder], fabHidden: [...was.fabHidden] }); draw(); }, reset); } }, icon('refresh'), t('reset')));
    draw();
  });
}
