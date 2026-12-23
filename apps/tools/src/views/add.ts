// A new download: links or magnets typed or pasted (several at once), a .torrent file chosen; the folder, the
// name, the connections; for a torrent, its files picked once the metadata is here.
import { nameDotExt } from '../ui/nameExt';
import { h, icon, openSheet, toast } from '../ui/dom';
import { t, formatBytes, countFiles, countVideos, localDigits, getLang } from '../i18n';
import { getEngine, parseSources, isVideo, magnetName, isTorrentBytes } from '../engine';
import type { Task, TaskSource, TorrentInfo } from '../engine/types';
import { canArchive, pickFiles } from '../archives';
import { isIos } from './ipa';
import { categoryOf, categoryDir } from '../downloads/categories';
import { getSettings, updateSettings } from '../settings';
import { ktPlugin, clipboardText } from '../native';
import { postPanel } from './addPost';
import { videoPanel, preferredFormat, nativeHls } from './addVideo';
import { galleryOf } from '../downloads/galleries';
import { videoEnabled, videoSupported, isVideoHost, warmVideo } from '../video/ytdlp';
import { socialOf, feedOf, isShortLink, resolveShort } from '../downloads/social';
import { probeUrl, splitName, type Probe } from '../downloads/probe';
import { freeSpaceAt } from '../archives';
import { videoNeed, roomFor } from '../video/space';
import { nativePlatform } from '../native';
import { wordsOf } from '../video/sites';
import { searchPanel } from './videoSearch';

const toBase64 = (buf: ArrayBuffer): string => { const b = new Uint8Array(buf); let s = ''; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };

/** The Add sheet; `pickTorrent` opens the file picker at once, `video` says a video page is wanted (from the + menu). */
export function addSheet(initial = '', how: { pickTorrent?: boolean; video?: boolean; torrent?: File; headers?: Record<string, string>; name?: string; /** The size the browser was told, shown until the link has been looked at. */ size?: number } = {}): void {
  const eng = getEngine();
  // (Its listener for «a link turned out to be a file» let go however the sheet goes — it piled up one per opening.)
  const sh = openSheet(t('addTitle'), t('close'), { onClose: () => { window.removeEventListener('kt:direct', onDirect); search.stop(); } });
  sh.el.classList.add('add-sheet');
  const ta = h('textarea', { rows: 3, class: 'add-input', dir: 'ltr', placeholder: t('addHint'), spellcheck: 'false', autocapitalize: 'off' }) as HTMLTextAreaElement; ta.value = initial;
  const fileIn = h('input', { type: 'file', accept: '.torrent,application/x-bittorrent', hidden: true }) as HTMLInputElement;
  let torrentFile: { name: string; b64: string } | null = null;
  const fileNote = h('p', { class: 'src', hidden: true });
  fileIn.addEventListener('change', async () => { const f = fileIn.files?.[0]; if (!f) return; const buf = await f.arrayBuffer(); if (!isTorrentBytes(new Uint8Array(buf))) { toast(t('notATorrentName', { name: f.name }), 'error', 6000); fileIn.value = ''; return; } torrentFile = { name: f.name, b64: toBase64(buf) }; fileNote.textContent = f.name; fileNote.hidden = false; clear.hidden = false; void metadata(); });
  const tools = h('div', { class: 'add-tools' },
    h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const s = await clipboardText(); if (!parseSources(s).length) { toast(t('nothingToPaste'), 'error'); return; } ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + s.trim(); clear.hidden = false; void metadata(); void refreshJar(); } }, icon('copy'), t('pasteLink')),
    ...(eng.can.torrents ? [h('button', { type: 'button', class: 'btn tonal small', onclick: () => fileIn.click() }, icon('file'), t('pickTorrentFile'))] : []),
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => { const one = parseSources(ta.value)[0]?.url ?? ''; sh.close(); void import('../downloads/prism').then((m) => m.grabberSheet(one)); } }, icon('link'), t('grabTitle')),
    ...(getSettings().addons.includes('archives') && canArchive() ? [h('button', { type: 'button', class: 'btn tonal small', onclick: async () => { const fs = await pickFiles(true); if (!fs.length) return; sh.close(); if (fs.length === 1) void import('./archiveBrowse').then((m) => m.browseArchive(fs[0])); else void import('./extract').then((m) => m.extractMany(fs)); } }, icon('archive'), t('openArchive')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void import('./extract').then((m) => m.createZipSheet()); } }, icon('plus'), t('createZip'))] : []));
  const s = getSettings();
  const dir = h('span', { class: 'grow', dir: 'auto' }, s.downloadDir || t('defaultFolder'));
  let dirChosen = false;
  const pick = async () => { try { let d: string | null = null; if (window.kurokawaTools?.pickDir) d = await window.kurokawaTools.pickDir(); else if (ktPlugin()) d = (await ktPlugin()!.pickDir()).dir; if (d) { updateSettings({ downloadDir: d, recentDirs: [d, ...(getSettings().recentDirs ?? []).filter((x) => x !== d)].slice(0, 8) }); drawDirs(); void showStorage(); if (!(await import('./folderAccess').then((m) => m.ensureFolderAccess(d!)))) { dir.textContent = t('defaultFolder'); return; } dir.textContent = d; dirChosen = true; } } catch (e) { toast(String((e as Error).message ?? e), 'error'); } };
  // «Save as»: the name and the extension apart, filled from the link once it is looked at (the site's name for it,
  // its size, what its bytes say it is), both free to change; the folder, with the ones used lately to pick from.
  const given = splitName(how.name ?? '');
  const name = h('input', { type: 'text', dir: 'auto', placeholder: t('fileName'), value: given.stem, class: 'grow' }) as HTMLInputElement;
  const ext = h('input', { type: 'text', dir: 'ltr', placeholder: t('extension'), value: given.ext, class: 'ext-in', spellcheck: 'false', autocapitalize: 'off' }) as HTMLInputElement;
  const sizeLine = h('div', { class: 'src add-size' }); const megaBox = h('div', { class: 'mega-box', hidden: true });
  // (A cloud's link — MEGA, Google Drive: its name and files read from the cloud; a folder's files chosen here.)
  let mega: { url: string; cloud: import('../downloads/cloud').Cloud; info: import('../downloads/cloud').CloudInfo; chosen: Set<string> } | null = null; const storageLine = h('div', { class: 'src add-storage' });
  let probed: Probe | null = null; let probeToken = 0; let probing: Promise<void> = Promise.resolve(); let nameTouched = !!how.name;
  name.addEventListener('input', () => { nameTouched = true; }); ext.addEventListener('input', () => { nameTouched = true; });
  const showStorage = async () => { const free = await freeSpaceAt(getSettings().downloadDir || '').catch(() => -1); if (free < 0) { storageLine.hidden = true; return; } storageLine.hidden = false; const need = probed?.size ?? videoNeed(video.picks()); storageLine.replaceChildren(icon('storage'), h('span', null, t('storageFree', { free: formatBytes(free) }))); if (need && need > free) storageLine.append(h('b', { class: 'danger' }, ` · ${t('storageShort')}`)); };
  const lookAt = async (u: string | null, hdrs?: Record<string, string>) => {
    const my = ++probeToken; probed = null;
    if (!u || !/^https?:/i.test(u)) { sizeLine.hidden = true; void showStorage(); return; }
    // (A video site's page or a post: what it offers comes from yt-dlp or the post reader — no HEAD, no first bytes of the page.)
    if (isVideoHost(u) || socialOf(u) || feedOf(u)) { sizeLine.hidden = true; mega = null; megaBox.hidden = true; void showStorage(); return; }
    sizeLine.hidden = false; sizeLine.replaceChildren(h('div', { class: 'spinner small' }), ` ${how.size && u === initial ? `${formatBytes(how.size)} · ` : ''}${t('lookingAtLink')}`);
    mega = null; megaBox.hidden = true;
    const C = await import('../downloads/cloud'); const cloud = await C.cloudOf(u);
    if (cloud) {
      sizeLine.replaceChildren(h('div', { class: 'spinner small' }), ` ${t('cloudReading', { service: cloud.service })}`);
      try {
        const info = await cloud.info(u); if (my !== probeToken) return;
        const st = { url: u, cloud, info, chosen: new Set(info.files.map((f) => f.id)) }; mega = st;
        const summary = () => { const known = info.files.filter((f) => f.size > 0); const total = known.reduce((n, f) => n + f.size, 0); const sz = !known.length ? t('sizeUnknown') : `${known.length < info.files.length ? '≥ ' : ''}${formatBytes(total)}`; sizeLine.replaceChildren(icon('cloud'), h('span', { dir: 'auto' }, `${cloud.service} · ${info.name} · ${info.folder ? `${t('megaFiles', { n: localDigits(info.files.length) })} · ` : ''}${sz}`)); if (info.more) sizeLine.append(h('b', { class: 'danger' }, ` · ${t('cloudMore')}`)); };
        summary();
        if (!info.files.length) sizeLine.append(h('b', { class: 'danger' }, ` · ${t('cloudEmpty')}`));
        if (!nameTouched && !info.folder) { const m = /^(.*?)(?:\.([^.]{1,8}))?$/.exec(info.name)!; name.value = m[1]; ext.value = m[2] ?? ''; }
        if (info.folder && info.files.length > 1) {
          const tick = () => { all.checked = st.chosen.size === info.files.length; all.indeterminate = st.chosen.size > 0 && !all.checked; count.textContent = t('cloudChosen', { n: localDigits(st.chosen.size), all: localDigits(info.files.length) }); };
          const rows = info.files.map((f) => { const cb = h('input', { type: 'checkbox', checked: true, onchange: () => { if (cb.checked) st.chosen.add(f.id); else st.chosen.delete(f.id); tick(); } }) as HTMLInputElement; const sz = h('small', { class: 'src' }, f.size > 0 ? formatBytes(f.size) : '…'); return { f, cb, sz, el: h('label', { class: 'dest-row mega-file' }, cb, h('span', { class: 'grow', dir: 'auto' }, f.path), sz) }; });
          const all = h('input', { type: 'checkbox', checked: true, onchange: () => { for (const r2 of rows) { r2.cb.checked = all.checked; if (all.checked) st.chosen.add(r2.f.id); else st.chosen.delete(r2.f.id); } tick(); } }) as HTMLInputElement;
          const count = h('small', { class: 'src' });
          // (A filter, for a big folder: «ep 0», «.mkv», «1080».)
          const filter = h('input', { type: 'search', class: 'mega-filter', dir: 'auto', placeholder: t('cloudFilter'), oninput: () => { const q = filter.value.trim().toLowerCase(); for (const r2 of rows) r2.el.hidden = !!q && !r2.f.path.toLowerCase().includes(q); } }) as HTMLInputElement;
          const onlyShown = h('button', { type: 'button', class: 'chip', onclick: () => { for (const r2 of rows) { r2.cb.checked = !r2.el.hidden; if (r2.cb.checked) st.chosen.add(r2.f.id); else st.chosen.delete(r2.f.id); } tick(); } }, icon('check'), t('cloudOnlyShown'));
          megaBox.replaceChildren(...(info.files.length > 8 ? [h('div', { class: 'mega-tools' }, filter, onlyShown)] : []), h('label', { class: 'dest-row mega-all' }, all, h('b', { class: 'grow' }, t('filesSelectAll')), count), h('div', { class: 'mega-files' }, ...rows.map((r2) => r2.el))); megaBox.hidden = false; tick();
          if (cloud.sizes) void cloud.sizes(info.files, (f, size) => { const r2 = rows.find((x) => x.f === f); if (size > 0) { f.size = size; if (r2) r2.sz.textContent = formatBytes(size); } else if (r2) r2.sz.textContent = '—'; if (my === probeToken) summary(); }, () => my !== probeToken);
        }
      } catch (e) { if (my !== probeToken) return; const m = String((e as Error).message ?? e); sizeLine.replaceChildren(icon('info'), h('b', { class: 'danger' }, C.cloudErrKey(m) ? t(m as 'megaErrGone') : `${cloud.service}: ${m}`)); }
      void showStorage(); return;
    }
    const r = await probeUrl(u, hdrs).catch(() => null); if (my !== probeToken) return;
    if (!r) { sizeLine.hidden = true; void showStorage(); return; }
    probed = r;
    if (!nameTouched) { name.value = r.stem; ext.value = r.ext; }
    const bits: (string | HTMLElement)[] = [];
    if (r.size) bits.push(formatBytes(r.size)); else bits.push(t('sizeUnknown'));
    if (r.resumable === false) bits.push(t('notResumable'));
    if (r.extFrom) bits.push(t(r.extFrom === 'bytes' ? 'extFromBytes' : 'extFromType', { ext: r.ext }));
    sizeLine.replaceChildren(icon('info'), h('span', null, `${t('size')}: ${bits.join(' · ')}`));
    if (r.page) sizeLine.append(h('b', { class: 'danger' }, ` · ${t('linkIsPage')}`));
    void showStorage();
  };
  // (A script's link on a site yt-dlp knows that gave a file: looked at now as the plain link it is.)
  const onDirect = (e: Event) => { const u = (e as CustomEvent<string>).detail; if (!sh.el.isConnected) { window.removeEventListener('kt:direct', onDirect); return; } if (sources()[0]?.url === u) probing = lookAt(u, sources()[0]?.headers); };
  window.addEventListener('kt:direct', onDirect);
  const recent = (): string[] => (getSettings().recentDirs ?? []).filter((d) => d && d !== getSettings().downloadDir).slice(0, 5);
  const dirMenu = h('div', { class: 'folder-chips', hidden: !recent().length }, ...recent().map((d) => h('button', { type: 'button', class: 'chip', dir: 'ltr', title: d, onclick: () => { updateSettings({ downloadDir: d }); dir.textContent = d; dirChosen = true; drawDirs(); void showStorage(); } }, icon('history'), d.split(/[\\/]/).filter(Boolean).pop() ?? d)));
  const drawDirs = () => { const r = recent(); dirMenu.hidden = !r.length; dirMenu.replaceChildren(...r.map((d) => h('button', { type: 'button', class: 'chip', dir: 'ltr', title: d, onclick: () => { updateSettings({ downloadDir: d }); dir.textContent = d; dirChosen = true; drawDirs(); void showStorage(); } }, icon('history'), d.split(/[\\/]/).filter(Boolean).pop() ?? d))); };
  const referer = h('input', { type: 'url', dir: 'ltr', placeholder: t('refererHint'), spellcheck: 'false', autocapitalize: 'off', value: how.headers?.Referer ?? how.headers?.referer ?? '' }) as HTMLInputElement;
  const seq = h('input', { type: 'checkbox', checked: s.sequentialVideo }) as HTMLInputElement;
  const paused = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const later = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const wifi = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const retry = h('input', { type: 'checkbox', checked: true }) as HTMLInputElement;
  const hidden = h('input', { type: 'checkbox' }) as HTMLInputElement;
  const conn = h('input', { type: 'number', min: '1', max: '32', value: '24', style: { width: '5em' } }) as HTMLInputElement;
  const filesBox = h('div', { class: 'add-files', hidden: true });
  let info: TorrentInfo | null = null; let chosen = new Set<number>(); let metaToken = 0;
  const saveAs = h('div', { class: 'save-as' },
    h('div', { class: 'field' }, h('span', { class: 'label' }, t('saveAs')), nameDotExt(name, ext)),
    sizeLine, megaBox, storageLine,
    h('div', { class: 'dest-row static' }, icon('folder'), h('span', { class: 'label' }, t('saveTo')), dir, (window.kurokawaTools || ktPlugin()) ? h('button', { type: 'button', class: 'btn text small', onclick: () => void pick() }, t('changeFolder')) : null),
    dirMenu);
  const quick = h('div', { class: 'check-grid' },
    ...(nativePlatform() === 'android' ? [h('label', { class: 'check-row' }, wifi, h('span', null, t('wifiOnlyThis')))] : []),
    h('label', { class: 'check-row' }, retry, h('span', null, t('retryOnFail'))),
    h('label', { class: 'check-row' }, hidden, h('span', null, t('hiddenFile'))),
    h('label', { class: 'check-row' }, paused, h('span', null, t('startPaused'))));
  const opts = h('details', { class: 'add-options' }, h('summary', null, t('addAdvanced')),
    h('label', { class: 'field' }, h('span', { class: 'label' }, t('refererPage')), referer),
    h('label', { class: 'check-row' }, seq, h('span', null, t('sequential'))),
    ...(getSettings().schedule.enabled ? [h('label', { class: 'check-row' }, later, h('span', null, t('downloadLater')))] : []),
    h('label', { class: 'field row' }, h('span', { class: 'label' }, t('connections')), conn));
  // (A cookie jar for this download — the jars that fit the link's site first — once the link is known.)
  let cookieJar = ''; const jarRow = h('div'); opts.append(jarRow); let jarHost = '';
  const refreshJar = async () => { const u = parseSources(ta.value)[0]?.url ?? ''; let host = ''; try { host = u ? new URL(u).host : ''; } catch { host = ''; } if (host === jarHost) return; jarHost = host; cookieJar = ''; const { jarPicker } = await import('../downloads/cookies'); const el = host ? await jarPicker(host, (id) => { cookieJar = id; video.setJar(id); }) : null; jarRow.replaceChildren(...(el ? [el] : [])); };
  void showStorage();
  // Through a debrid service (the Debrid add-on with a key): the cloud fetches it, the app downloads the result.
  const viaDebrid = h('input', { type: 'checkbox', checked: getSettings().debridDefault }) as HTMLInputElement;
  const debridRow = h('label', { class: 'check-row debrid-row', hidden: true }, viaDebrid, h('span', null, t('viaDebrid')));
  void import('../debrid').then(async (m) => { const svc = await m.preferredDebrid(); if (svc) { debridRow.hidden = false; debridRow.lastChild!.textContent = t('viaDebridNamed', { service: svc.name }); } });
  // (A page yt-dlp read — a post on X, a reel, a video — is not a file: no name to give it, no «web page» warning.)
  // (A known video site's link yt-dlp could not read: Download is off — its page is never what is wanted —, the panel says why.)
  const video = videoPanel(() => {
    const words = video.label(); const page = words !== null; const was = sh.el.classList.contains('as-video'); sh.el.classList.toggle('as-video', page); sh.actions.classList.toggle('mix-actions', page || search.on()); sh.el.classList.toggle('as-shut', video.shut() && !page); if (page) void showStorage();
    // (The sheet's own switches stand under the video's «More» while it is a video.)
    if (page && !was) { video.slot.append(quick, debridRow, opts); ta.scrollTop = 0; } else if (!page && was) saveAs.after(quick, debridRow, opts);
    if (goBtn && !search.on()) { const off = video.unread() && !post.picks() && sources().length === 1 && !!sh.el.querySelector('.video-failed'); goBtn.disabled = off || (page && video.none()); goBtn.title = off ? t('vPageNotSaved') : ''; if (page || was) goBtn.lastChild!.textContent = words ?? t('addStart'); }
  });
  // (Words instead of a link: YouTube searched for them — videoSearch.ts.)
  let wasSearch = false;
  const search = searchPanel({ start: !!how.video, open: (u) => { ta.value = u; clear.hidden = false; void metadata(); void refreshJar(); sh.body.scrollTop = 0; }, words: (w) => { ta.value = w; void metadata(); },
    told: () => { const on = search.on(); sh.el.classList.toggle('as-search', on); sh.actions.classList.toggle('mix-actions', on || sh.el.classList.contains('as-video')); ta.dir = on ? 'auto' : 'ltr'; if (goBtn && on !== wasSearch) { goBtn.replaceChildren(icon(on ? 'search' : 'download'), on ? t('vsGo') : t('addStart')); goBtn.disabled = false; goBtn.title = ''; } wasSearch = on; } });
  // (A post's photos and videos read here at once — «auto-grab» —; then they are what «Download» adds.)
  let goBtn: HTMLButtonElement | null = null;
  const post = postPanel(() => { const pp = post.picks(); sh.el.classList.toggle('as-post', !!pp); if (goBtn && !search.on()) goBtn.lastChild!.textContent = pp ? t('grabAddN', { n: (getLang() === 'ar' ? localDigits : countFiles)(pp.length) }) : video.label() ?? t('addStart'); },
    // (The post's video in its qualities: yt-dlp asked only now — the post reader already listed it.)
    () => { const u = sources()[0]?.url; if (!u) return; void post.read(null); video.check(u); });
  const zipBox = h('div', { class: 'add-files', hidden: true }); let zipFor = '';
  // A Hugging Face model's page: offered to the model window, where its files can be picked.
  const hfBox = h('div', { class: 'plan-note hf-offer', hidden: true });
  // (A link to an iOS app, on an iPhone: offered to the installer — SideStore, AltStore, TrollStore.)
  const peekIpa = (u: string | null): boolean => { if (!u || !/\.ipa(\?|$)/i.test(u) || !isIos()) return false; hfBox.hidden = false; hfBox.replaceChildren(icon('apps'), h('span', { class: 'grow' }, t('ipaOffer')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void import('./ipa').then((m) => m.ipaSheet({ url: u })); } }, t('ipaInstallIt'))); return true; };
  const peekHf = (u: string | null) => peekIpa(u) || void import('../hf/hf').then((HF) => {
    if (!u || !HF.isHfLink(u)) { hfBox.hidden = true; void Promise.all([import('../downloads/social'), import('../links/resolve')]).then(async ([S, R]) => { if (!u || (!S.socialOf(u) && !S.feedOf(u) && !galleryOf(u) && !(await R.readsAsPost(u)))) { void post.read(null); return; } // (Only when needed: a post the video panel reads — a video or a GIF, its qualities here — stays in this sheet with
      // «Show them» on offer; one it cannot read — photos — opens its photos and videos at once.)
      void (async () => {
        // (Read at once, in this sheet: its photos and videos listed, ticked; nothing to list — or turned off — the rest as before.)
        // (One path with a fallback: a post goes to the post reader first; yt-dlp is asked only when the reader could not
        // list anything — and only then is the Video add-on set up, for a post that needs it.)
        if (getSettings().socialAuto !== false && sources().length === 1 && (await post.read(u))) return;
        if (!sh.el.isConnected || sources()[0]?.url !== u) return;
        if (isVideoHost(u)) { video.check(u); await video.busy(); if (!sh.el.isConnected || sources()[0]?.url !== u) return; }
        const read = !!video.picks(); if (read) post.quiet();
        // (Neither read it — a photo post yt-dlp has no video in, a profile —: the grabber, at once, as before; it tries the
        // computer's gallery-dl too, and says why when nothing can be read.)
        if (!read && getSettings().socialAuto !== false && sh.el.isConnected && sources().length === 1) { sh.close(); void import('../downloads/prism').then((m) => m.grabberSheet(u)); return; }
        hfBox.hidden = false; hfBox.replaceChildren(icon('images'), h('span', { class: 'grow' }, t('socialOffer')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void import('../downloads/prism').then((m) => m.grabberSheet(u)); } }, t('socialOpen')));
      })(); }); return; }
    void post.read(null); hfBox.hidden = false; hfBox.replaceChildren(icon('puzzle'), h('span', { class: 'grow' }, t('hfOffer')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => { sh.close(); void import('./models').then((m) => m.modelsSheet(u)); } }, t('hfOpen')));
  });
  const clear = h('button', { type: 'button', class: 'icon-btn add-clear', 'aria-label': t('clearField'), title: t('clearField'), hidden: !initial, onclick: () => {
    ta.value = ''; torrentFile = null; fileIn.value = ''; fileNote.hidden = true; if (!how.name) { name.value = ''; ext.value = ''; nameTouched = false; }
    clear.hidden = true; check.hidden = true; void metadata(); void refreshJar(); ta.focus(); } }, icon('close')) as HTMLButtonElement;
  sh.body.append(h('div', { class: 'add-field' }, ta, clear), hfBox, post.el, search.el, video.el, tools, fileNote, fileIn, filesBox, zipBox, saveAs, quick, debridRow, opts);
  const go = h('button', { type: 'button', class: 'btn primary' }, icon('download'), t('addStart')) as HTMLButtonElement; goBtn = go;
  // (A batch: every link looked at first — what is not a file, what needs a sign-in, what is gone, what is here already — and the sizes against the free space.)
  const check = h('button', { type: 'button', class: 'btn tonal', hidden: true, onclick: () => void checkBatch() }, icon('check'), t('preflightCheck')) as HTMLButtonElement;
  const checkBatch = async () => {
    const srcs = sources(); if (srcs.length < 2) return; check.disabled = true; check.replaceChildren(icon('check'), t('preflightRunning'));
    try {
      const { preflight, addable } = await import('../downloads/preflight'); const { pageLike } = await import('./addVideo');
      const r = await preflight(srcs, { dir: getSettings().downloadDir, videoEnabled: videoEnabled(), isVideoHost, pageLike });
      const ps = openSheet(t('preflightTitle'), t('close'), { stack: true }); const boxes: [HTMLInputElement, TaskSource][] = [];
      const VERDICT: Record<string, [string, string]> = { ok: ['check', 'preflightOk'], video: ['film', 'preflightVideo'], torrent: ['magnet', 'preflightTorrent'], unsupported: ['close', 'preflightUnsupported'], auth: ['key', 'preflightAuth'], notFound: ['alert', 'preflightNotFound'], page: ['globe', 'preflightPage'], have: ['folder', 'preflightHave'], error: ['alert', 'preflightError'] };
      const counts = r.items.reduce((a, c) => { a[c.verdict] = (a[c.verdict] ?? 0) + 1; return a; }, {} as Record<string, number>);
      ps.body.append(h('p', { class: 'hint' }, Object.entries(counts).map(([v, c]) => `${t(VERDICT[v][1] as 'preflightOk')}: ${localDigits(String(c))}`).join(' · ')),
        h('p', { class: 'src' + (r.short ? ' danger' : '') }, icon('storage'), ' ', r.free >= 0 ? t('preflightSpace', { need: formatBytes(r.need), free: formatBytes(r.free) }) : t('preflightNeed', { need: formatBytes(r.need) }), r.short ? ` · ${t('storageShort')}` : ''),
        h('div', { class: 'dest-list' }, ...r.items.map((c) => { const [ic, key] = VERDICT[c.verdict]; const cb = h('input', { type: 'checkbox', checked: addable(c.verdict) }) as HTMLInputElement; boxes.push([cb, c.src]); return h('label', { class: 'dest-row' + (addable(c.verdict) ? '' : ' off') }, cb, icon(ic), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'ltr' }, c.name || c.src.url || c.src.magnet || 'torrent'), h('small', { class: 'src' }, t(key as 'preflightOk') + (c.status ? ` · HTTP ${localDigits(String(c.status))}` : '') + (c.size ? ` · ${formatBytes(c.size)}` : '')))); })));
      ps.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => { for (const [cb] of boxes) cb.checked = !boxes.every(([b]) => b.checked); } }, t('preflightToggle')),
        h('button', { type: 'button', class: 'btn primary', onclick: () => { const keep = boxes.filter(([cb]) => cb.checked).map(([, s]) => s); if (!keep.length) { toast(t('preflightNone'), 'error'); return; } ta.value = keep.map((s) => s.url ?? s.magnet ?? '').filter(Boolean).join('\n'); if (!keep.some((s) => s.torrent)) torrentFile = null; ps.close(); go.click(); } }, icon('download'), t('preflightAddChecked')));
    } catch (e) { toast(String((e as Error).message ?? e), 'error'); }
    check.disabled = false; check.replaceChildren(icon('check'), t('preflightCheck'));
  };
  sh.actions.append(check, go);
  // (One torrent typed or chosen: its files, to pick from, once the engine has read its metadata.)
  const peekZip = async (u: string | null) => { if (!u || !/\.(zip|cbz|apks|xapk|apkm)(\?|$)/i.test(u)) { zipBox.hidden = true; zipFor = ''; return; } if (zipFor === u) return; zipFor = u; zipBox.hidden = false; zipBox.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), ` ${t('zipPeeking')}`)); const m = await import('../downloads/prism'); const r = await m.remoteZipEntries(u).catch(() => null); if (zipFor !== u) return; if (!r) { zipBox.hidden = true; return; } zipBox.replaceChildren(h('details', null, h('summary', null, `${t('archiveContents')} · ${countFiles(r.entries.length)} · ${formatBytes(r.total)}`), h('div', { class: 'file-rows' }, ...r.entries.slice(0, 300).map((e) => h('div', { class: 'file-row' }, h('span', { class: 'grow', dir: 'ltr' }, e.path), h('small', { class: 'src' }, formatBytes(e.size))))))); };
  const metadata = async () => {
    search.text(ta.value);
    { let one = sources(); let u = one.length === 1 && one[0].url ? one[0].url : null;
      // (A short link — t.co —: followed once by the app's own requests, then taken as the link it leads to, shown in the field.)
      if (u && (isShortLink(u) || (await import('../links/normalize')).isShareLink(u))) { const to = isShortLink(u) ? await resolveShort(u) : await (await import('../links/resolve')).followShare(u); if (to && sources()[0]?.url === u) { ta.value = ta.value.replace(u, () => to); one = sources(); u = to; } }
      // (A post the reader will read first: yt-dlp waits — peekHf asks it only if the reader lists nothing.)
      const readerFirst = !!u && one.length === 1 && getSettings().socialAuto !== false && !!socialOf(u);
      if (how.video && u) { const { forcePage } = await import('../downloads/direct'); forcePage(u); }
      video.check(readerFirst ? null : u); void peekZip(u); peekHf(u); probing = lookAt(u, one[0]?.headers); saveAs.classList.toggle('many', one.length > 1 || !!(one[0]?.magnet || one[0]?.torrent)); }
    if (!eng.torrentInfo || !eng.can.pickFiles) return;
    const srcs = sources(); if (srcs.length !== 1 || !(srcs[0].magnet || srcs[0].torrent)) { filesBox.hidden = true; info = null; return; }
    const my = ++metaToken;
    filesBox.hidden = false; filesBox.replaceChildren(h('div', { class: 'center small' }, h('div', { class: 'spinner small' }), ` ${t('fetchingMetadata')}`));
    try {
      const got = await eng.torrentInfo(srcs[0]); if (my !== metaToken) return;
      info = got; const pf = await import('./pickFiles'); const fs = pf.guess(got); chosen = new Set(pf.defaultPick(fs)); drawFiles(fs, pf.fileChooser);
    } catch { if (my === metaToken) filesBox.hidden = true; }
  };
  // (Each file's episode read from its name; extras — creditless openings, previews, samples — left unticked.)
  const drawFiles = (fs: import('./pickFiles').FileGuess[], chooser: typeof import('./pickFiles').fileChooser) => {
    if (!info) return;
    filesBox.replaceChildren(h('div', { class: 'add-files-head' }, h('b', { dir: 'auto' }, info.name)), chooser(fs, chosen, () => undefined));
  };
  // (A link handed over by the app's browser: the site's cookies, page and identity go with it.)
  const sources = (): TaskSource[] => { if (search.on()) return []; const ref = referer.value.trim(); const out = parseSources(ta.value).map((x) => (how.headers && x.url && x.url === initial.trim() ? { ...x, headers: how.headers } : x)).map((x) => (ref && x.url ? { ...x, headers: { ...(x.headers ?? {}), Referer: ref } } : x)); if (torrentFile) out.push({ torrent: torrentFile.b64 }); return out; };
  // (A paste or a drop — or many characters at once, as a keyboard's paste that says nothing — is looked at at once; typing waits 600 ms.)
  let typeTimer = 0; let lastLen = ta.value.length;
  ta.addEventListener('input', (e: Event) => { clear.hidden = !ta.value; clearTimeout(typeTimer); const how = (e as InputEvent).inputType ?? ''; const jump = Math.abs(ta.value.length - lastLen) > 8; lastLen = ta.value.length;
    if (how === 'insertFromPaste' || how === 'insertFromDrop' || jump) { void metadata(); void refreshJar(); } else typeTimer = window.setTimeout(() => { void metadata(); void refreshJar(); }, 600);
    check.hidden = parseSources(ta.value).length < 2; });
  // (The Video add-on's runtime made ready while the person pastes.)
  warmVideo();
  if (initial) { void metadata(); void refreshJar(); check.hidden = parseSources(ta.value).length < 2; }
  // (One run at a time: the button off before the first wait — a double tap added everything twice, two downloads into one .part.)
  let going = false;
  go.addEventListener('click', async () => { if (going) return; going = true; go.disabled = true; try { await goOnce(); } finally { going = false; go.disabled = false; } });
  const goOnce = async () => {
    if (search.on()) { ta.blur(); await search.run(); return; }
    const srcs = sources();
    if (!srcs.length) { toast(t('invalidLink'), 'error'); ta.focus(); return; }
    // (A post read here: what is ticked of it, each at full quality — never the post's page saved as a file.)
    const pp = post.picks();
    if (pp && srcs.length === 1) {
      if (!pp.length) { toast(t('postNonePicked'), 'error'); return; }
      go.disabled = true;
      const { addGrabbed } = await import('../downloads/prism'); const r = await addGrabbed(pp);
      toast(t('grabAdded', { n: (getLang() === 'ar' ? localDigits : countFiles)(r.n) })); if (r.noVideo) toast(t('grabNeedsVideo'), 'error', 6000); sh.close(); return;
    }
    if (!debridRow.hidden && viaDebrid.checked) {
      go.disabled = true;
      try { const { sendToDebrid } = await import('../debrid/transfers'); for (const src of srcs) { const r = await sendToDebrid(src, { dir: getSettings().downloadDir || undefined, name: srcs.length === 1 && name.value.trim() ? `${name.value.trim()}${ext.value.trim() ? `.${ext.value.trim()}` : ''}` : undefined }); toast(r.kind === 'cloud' ? t('debridSent', { name: r.name }) : t('taskAdded', { name: r.name })); } sh.close(); }
      catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); go.disabled = false; }
      return;
    }
    if (!eng.can.torrents && srcs.some((x) => x.magnet || x.torrent)) { toast(t('noEngine'), 'error'); return; }
    // (Already in the list — the same link, or the same torrent by its info-hash —: asked before adding it again.)
    { const { duplicateOf } = await import('../downloads/extras'); const have = await eng.list().catch(() => []); const dup = srcs.map((x) => duplicateOf(x, have)).find(Boolean);
      if (dup && !(await askDuplicate(dup.name))) return; }
    go.disabled = true;
    // A page yt-dlp read (one video, or a playlist's videos), and video-site links among several: video tasks.
    const videoDir = dirChosen ? (getSettings().downloadDir || undefined) : (categoryDir(categoryOf('x.mp4')) ?? (getSettings().downloadDir || undefined));
    try {
      await video.busy();
      // (A choice that needs ffmpeg and it is not here: the same card as everywhere offers it; declined, nothing is added — an «as is» audio choice needs none.)
      if (!(await video.gate())) { go.disabled = false; return; }
      const picks = video.picks();
      // (A disk with too little left for the chosen quality: said before, not after most of it came.)
      if (picks && !(await roomFor(picks, videoDir ?? ''))) { go.disabled = false; return; }
      // (A video site's page is never what was wanted: unread, it is said so and nothing is added.)
      if (!picks && (video.unread() || srcs.some((x) => x.url && isVideoHost(x.url) && !videoEnabled() && videoSupported()))) { toast(t('videoCantRead'), 'error', 6000); go.disabled = false; return; }
      // (A link that gives a web page where a file was expected: its files and videos looked for, or the page itself
      // saved only when that is what is chosen.)
      if (!picks && srcs.length === 1 && srcs[0].url) await probing.catch(() => undefined);
      if (!picks && srcs.length === 1 && probed?.page && !/\.html?$/i.test(ext.value)) {
        const how2 = await askPage(srcs[0].url ?? ''); if (!how2) { go.disabled = false; return; }
        if (how2 === 'grab') { sh.close(); void import('../downloads/prism').then((m) => m.grabberSheet(srcs[0].url ?? '')); return; }
      }
      if (picks) { const { match } = await import('../downloads/rules'); let at = 0; for (const p of picks) { if (picks.length > 20 && !(at++ % 10)) go.lastChild!.textContent = t('vpAdding', { n: localDigits(at), all: localDigits(picks.length) }); const rule = match({ url: p.url }, 'video'); const meta = { ...p.meta, ...(rule?.then.wifiOnly ? { wifiOnly: true } : {}), ...(rule?.then.later ? { later: true } : {}) }; const tk = await eng.add({ source: { url: p.url }, dir: dirChosen ? videoDir : (rule?.then.dir || videoDir), paused: paused.checked || !!p.paused, video: { ...p.video, ...(cookieJar ? { cookieJar } : {}), ...(rule?.then.audioOnly ? { audioOnly: true, format: undefined, container: undefined } : {}), ...(rule?.then.subs ? { subs: rule.then.subs } : {}), ...(rule?.then.audioOnly || rule?.then.subs ? { args: undefined } : {}) }, ...(Object.keys(meta).length ? { meta } : {}) }); if (p.meta?.soon) void import('../video/live').then((m) => m.sayAt(tk, p.video.title ?? p.url, p.meta!.soon!, p.video.thumbnail)).catch((e) => console.warn('begins', e)); } toast(picks.length === 1 ? t('taskAdded', { name: picks[0].video.title ?? picks[0].url }) : t('vpAddedN', { n: countVideos(picks.length) })); sh.close(); return; }
    } catch (e) { toast(t('taskFailed', { error: String((e as Error).message ?? e) }), 'error', 5000); go.disabled = false; return; }
    // (A batch goes on past a link that fails — the others added, the failed ones said at the end and left alone in
    // the box —; a link that comes twice in it is added once.)
    const { safeDecode } = await import('../downloads/probe'); const { duplicateOf } = await import('../downloads/extras');
    const added: Task[] = []; const failed: [TaskSource, string][] = [];
    for (const src of srcs) {
      if (srcs.length > 1 && duplicateOf(src, added)) continue;
      try {
        // (A cloud's link — MEGA, Google Drive: its chosen files, each a download of its own.)
        { const C = await import('../downloads/cloud'); const cloud = await C.cloudOf(src.url); if (cloud && src.url) {
          const info = mega?.url === src.url ? mega.info : await cloud.info(src.url); const files = mega?.url === src.url ? info.files.filter((f) => mega!.chosen.has(f.id)) : info.files;
          if (!files.length) { toast(t('pickNoneChosen'), 'error'); go.disabled = false; return; }
          if (!info.folder && srcs.length === 1 && name.value.trim()) files[0] = { ...files[0], name: `${name.value.trim()}${ext.value.trim() ? `.${ext.value.trim().replace(/^\.+/, '')}` : ''}` };
          const meta: NonNullable<Task['meta']> = {}; if (later.checked) meta.later = true; if (wifi.checked) meta.wifiOnly = true;
          const r = await cloud.add(eng, info, files, { dir: getSettings().downloadDir || undefined, paused: paused.checked, meta }, src.url); added.push({ source: src } as Task);
          if (!r.tasks.length) { const m = r.error ?? 'driveErrGone'; throw new Error(C.cloudErrKey(m) ? t(m as 'megaErrGone') : m); }
          toast(r.tasks.length === 1 && !r.failed ? t('taskAdded', { name: r.tasks[0].name }) : t('cloudAdded', { service: cloud.service, n: localDigits(r.tasks.length), name: info.name }) + (r.failed ? ` · ${t('cloudSomeFailed', { n: localDigits(r.failed) })}${r.error && C.cloudErrKey(r.error) ? ` (${t(r.error as 'megaErrGone')})` : ''}` : ''), r.failed ? 'error' : undefined, r.failed ? 6000 : undefined); continue;
        } }
        if (srcs.length > 1 && src.url && videoEnabled() && isVideoHost(src.url)) { const tk = await eng.add({ source: src, dir: videoDir, paused: paused.checked, video: { ...preferredFormat(), container: preferredFormat().audioOnly ? undefined : getSettings().videoContainer, embedThumb: getSettings().videoEmbedThumb, sponsorblock: getSettings().videoSponsor } }); added.push({ source: src } as Task); toast(t('taskAdded', { name: tk.name || src.url })); continue; }
        const videoish = !!src.magnet || !!src.torrent || isVideo(src.url ?? '');
        if (info && srcs.length === 1 && !chosen.size) { toast(t('pickNoneChosen'), 'error'); go.disabled = false; return; }
        const files = info && srcs.length === 1 && chosen.size < info.files.length ? [...chosen] : undefined;
        const catDir = !getSettings().downloadDir ? undefined : categoryDir(categoryOf(src.url ? safeDecode(src.url.split('?')[0].split('/').pop() ?? '') : magnetName(src.magnet ?? '') ?? '', src.magnet || src.torrent ? 'torrent' : 'http'));
        const wait = later.checked && !(await import('../downloads/background')).inWindow();
        const fullName = srcs.length === 1 && name.value.trim() ? `${hidden.checked && !name.value.trim().startsWith('.') ? '.' : ''}${name.value.trim()}${ext.value.trim() ? `.${ext.value.trim().replace(/^\.+/, '')}` : ''}` : undefined;
        const meta: NonNullable<Task['meta']> = {}; if (later.checked) meta.later = true; if (wifi.checked) meta.wifiOnly = true; if (!retry.checked) meta.noRetry = true; if (hidden.checked) meta.hidden = true;
        // (A rule that fits the link: its folder, its «later» and «Wi‑Fi only», its connections — unless the reader chose otherwise here.)
        const { match, kindOf } = await import('../downloads/rules'); const rule = match(src, kindOf(src, !!src.url && isVideoHost(src.url)));
        if (rule?.then.later) meta.later = true; if (rule?.then.wifiOnly) meta.wifiOnly = true;
        if (cookieJar) meta.cookieJar = cookieJar;
        if (src.url && nativeHls(src.url)) { meta.hls = true; const q = rule?.then.quality || getSettings().videoQuality; if (/^\d+/.test(q)) meta.quality = `${parseInt(q, 10)}p`; }
        // (Added paused only to wait for the «later» window: marked, so the scheduler starts it — not one paused by choice.)
        const waitWin = wait || (!!rule?.then.later && !(await import('../downloads/background')).inWindow()); if (waitWin && !paused.checked) meta.schedPaused = true;
        const tk = await eng.add({ source: src, dir: dirChosen ? (getSettings().downloadDir || undefined) : (rule?.then.dir || catDir || getSettings().downloadDir || undefined), name: fullName, sequential: videoish && seq.checked, paused: paused.checked || waitWin, connections: rule?.then.connections || Number(conn.value) || 8, files, ...(Object.keys(meta).length ? { meta } : {}) });
        added.push({ source: src } as Task); toast(t('taskAdded', { name: tk.name || magnetName(src.magnet ?? '') || src.url || '' }));
      } catch (e) { failed.push([src, String((e as Error).message ?? e)]); }
    }
    if (!failed.length) { sh.close(); return; }
    if (srcs.length === 1) { toast(t('taskFailed', { error: failed[0][1] }), 'error', 5000); return; }
    ta.value = failed.map(([s]) => s.url ?? s.magnet ?? '').filter(Boolean).join('\n'); if (!failed.some(([s]) => s.torrent)) torrentFile = null; clear.hidden = !ta.value; check.hidden = parseSources(ta.value).length < 2;
    toast(t('batchSomeFailed', { n: localDigits(failed.length), error: failed[0][1] }), 'error', 8000);
  };
  search.text(ta.value); if (how.video) ta.placeholder = t('vsPlace');
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.isComposing && wordsOf(ta.value)) { e.preventDefault(); search.text(ta.value); if (search.on()) go.click(); } });
  if (how.torrent) { const f = how.torrent; void f.arrayBuffer().then((b) => { if (!isTorrentBytes(new Uint8Array(b))) { toast(t('notATorrentName', { name: f.name }), 'error', 6000); return; } torrentFile = { name: f.name, b64: toBase64(b) }; fileNote.textContent = f.name; fileNote.hidden = false; void metadata(); }); }
  else if (how.pickTorrent) fileIn.click(); else setTimeout(() => ta.focus(), 60);
}

/** «Already in your downloads»: added again, or not. */
/** A link that gives a web page: what to do with it — look for its files and videos, or save the page itself. */
function askPage(link: string): Promise<'grab' | 'save' | null> {
  return new Promise((resolve) => {
    let done = false; const sh = openSheet(t('pageTitle'), t('cancel'), { stack: true }); const end = (v: 'grab' | 'save' | null) => { if (done) return; done = true; sh.close(); resolve(v); };
    sh.body.append(h('p', null, t('pageBody')), h('p', { class: 'src', dir: 'ltr' }, link));
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => end('save') }, t('pageSave')), h('button', { type: 'button', class: 'btn primary', onclick: () => end('grab') }, icon('search'), t('pageGrab')));
    const mo = new MutationObserver(() => { if (!sh.el.isConnected) { mo.disconnect(); if (!done) { done = true; resolve(null); } } }); mo.observe(document.body, { childList: true });
  });
}
function askDuplicate(name: string): Promise<boolean> {
  return new Promise((resolve) => {
    let done = false; const sh = openSheet(t('dupTitle'), t('cancel'), { stack: true }); const end = (v: boolean) => { if (done) return; done = true; sh.close(); resolve(v); };
    sh.body.append(h('p', null, t('dupBody')), h('p', { class: 'src', dir: 'auto' }, name));
    sh.actions.append(h('button', { type: 'button', class: 'btn text', onclick: () => end(false) }, t('cancel')), h('button', { type: 'button', class: 'btn primary', onclick: () => end(true) }, t('dupAddAgain')));
    const mo = new MutationObserver(() => { if (!sh.el.isConnected) { mo.disconnect(); if (!done) { done = true; resolve(false); } } }); mo.observe(document.body, { childList: true });
  });
}
