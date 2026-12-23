// One download's page, laid out as Prism's details window: the file and its address (copied with a tap) with its
// state, the meter (the percentage large, done of the whole, speed, time left, connections), the file map, then
// the connections at work beside the speed chart (Now · Average · Peak · Time left); its files (each to download,
// skip or put first), Info, the log; and what can be done with it.
import { swarmCard } from './swarm';
import { missedNote } from '../downloads/subsAgain';
import { canGetSubs, extrasNote } from '../downloads/subsMissed';
import { personStep, takeStep } from '../downloads/failStep';
import { filesCard, type FilesCard } from './taskFiles';
import { canArchive, isArchiveName } from '../archives';
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { ktPlugin, nativePlatform } from '../native';
import { getSettings } from '../settings';
import { t, localDigits } from '../i18n';
import { liveLine } from '../downloads/live';
import { liveNote, pauseWords } from '../video/live';
import { plainEngineError, failureOf, videoWords, videoWordsReady, hideRaw, CERT } from '../downloads/errors';
import { nameNodes, setName, nameDir } from '../ui/fileName';
import { layoutNow, tidyOff } from '../downloads/layoutRuntime';
import { tidiedOf, tidyable, undoTidy, stopSeedingAndTidy } from '../downloads/tidy';
import { getEngine, displayName, isVideo, mainFilePath } from '../engine';
import { trailOf, autoRelinkOn, setAutoRelink, expired, replayTrail } from '../downloads/relink';
import type { Task } from '../engine/types';
import { back, navigate } from '../router';
import { stateLabel } from './downloads';
import { openTaskMenu } from './downloadsMenu';
import { showRoute } from './downloadsOptions';
import { historyOf, fileMap, lanes, speedChart, logList, meter, infoList } from './taskmap';
import { torEngineBadge } from './engineInfo';
/** (Stage M3: the torrent's engine in its details, debuggable builds only.) */
const torEngineInfo = (x: Task): [string, string][] => { const b = torEngineBadge(x); return b ? [[t('torEngine'), b]] : []; };
import { categoryOf } from '../downloads/categories';
import { readyStrip, type ReadyStrip } from './readyStrip';

/** `o.onClose`: shown in the downloads' own details pane (a computer's two panes, views/downloads.ts): «Close» in place of
 *  the arrow back, and the pane closed — not the page left — when the download is removed or gone. */
export function taskView(id: string, o: { onClose?: () => void } = {}): HTMLElement & { dispose?: () => void } {
  const eng = getEngine();
  const leave = () => { if (o.onClose) o.onClose(); else back('/'); };
  const title = h('div', { class: 'title echo' }, h('span', { dir: 'auto' }, '…'));
  const body = h('div', { class: 'body task-detail' });
  // (DL1-A) The download's own menu — the same as its row's ⋮ in the list — beside Close.
  // (Opened in the same turn as the click: a computer's menu is placed under the button the event names — FULLFIX1: an
  // import first lost it, and the menu opened at the window's left edge.)
  const more = iconButton('more', t('more'), (e: Event) => { if (task) openTaskMenu(task, e, { leave }); }); more.classList.add('task-more');
  const root = h('div', { class: 'view task-view' + (o.onClose ? ' in-pane' : '') }, h('header', { class: 'topbar' }, o.onClose ? null : iconButton('back', t('back'), leave), title, h('span', { class: 'topbar-actions task-head-acts' }, more, o.onClose ? iconButton('close', t('close'), leave) : null)), body) as HTMLElement & { dispose?: () => void };
  let task: Task | null = null; let filesOpen = true;
  const draw = () => {
    if (!task) return;
    if (task.kind === 'video' && task.state === 'failed' && !videoWordsReady()) void videoWords().then(draw, () => undefined);
    const x = task; const name = displayName(x); const hst = historyOf(x);
    setName(title.firstChild as HTMLElement, name);
    const link = x.source.url ?? x.source.magnet ?? '';
    // (0.21 P9: with DoH on, one quiet line — which resolver found the site, or that the system's DNS did.)
    const dohSlot = h('div', { class: 'doh-slot' }); if (x.kind !== 'torrent' && x.source.url && getSettings().doh !== 'off') void import('../ui/dohLine').then((m) => dohSlot.append(m.dohLine(x.source.url!))).catch(() => undefined);
    const live = x.state === 'downloading' || x.state === 'metadata';
    const hero = h('section', { class: 'card kt-hero' },
      h('span', { class: 'task-kind big' }, icon(x.kind === 'torrent' ? 'magnet' : categoryOf(name, x.kind).icon)),
      h('div', { class: 'grow' }, h('div', { class: 'kt-name', dir: nameDir(name) }, ...nameNodes(name)),
        link ? h('div', { class: 'kt-url' }, icon('link'), h('span', { class: 'sel', dir: 'ltr' }, link), h('button', { type: 'button', class: 'kt-copy', 'aria-label': t('copyLink'), onclick: () => void import('./cardActions').then((m) => m.copyAndSay(link)) }, icon('copy'))) : null,
        h('div', { class: 'kt-badges' }, h('span', { class: `kt-badge state-${x.state}` }, live ? h('span', { class: 'kt-live' }) : null, stateLabel(x.state)),
          x.kind !== 'torrent' && (x.segments?.length ?? 0) > 1 ? h('span', { class: 'kt-badge ok' }, icon('check'), t('badgeResumable')) : null), dohSlot));
    // (A file download's own speed limit, in KB/s; 0 lifts it. The engine's global limit still caps everything.)
    const limitRow = x.kind === 'http' && eng.setTaskLimits && x.state !== 'done' ? h('label', { class: 'field row task-limit' }, h('span', { class: 'label' }, t('taskSpeedLimit')), h('input', { type: 'number', inputmode: 'numeric', min: '0', value: String(Math.round(((x as Task & { limitDown?: number }).limitDown ?? 0) / 1024)), placeholder: '0', onchange: (e: Event) => void eng.setTaskLimits!(x.id, Math.max(0, Number((e.target as HTMLInputElement).value) || 0) * 1024, 0).then(() => toast(t('done'))).catch(() => undefined) })) : null;
    const hlsLine = (x.meta?.hls || x.kind === 'video') && (x.state === 'downloading' || x.state === 'metadata') && liveLine(x) ? h('p', { class: 'src kt-said' }, icon('film'), ' ', liveLine(x)) : null;
    const acts = h('div', { class: 'task-detail-actions' });
    // (One held by the app — Wi‑Fi only on mobile data, a low battery —: «Download now», started in spite of the hold.)
    // (One main action: a failed download with nothing in the file is «Try again»; with part of it here, «Resume»; a held or paused one, «Resume» / «Download now».)
    // (One only the person can mend: signing in, or the page itself, first; trying again stays, second.)
    const f = x.state === 'failed' ? failureOf(x.error, x.kind) : null; const own = personStep(f);
    if (own) acts.append(h('button', { type: 'button', class: 'btn primary', 'data-act': f!.step, onclick: () => void takeStep(x, f!) }, icon(own.icon), own.label));
    if (x.state === 'paused' || x.state === 'failed') { const fresh = x.state === 'failed' && !(x.done > 0) && !x.heldBy; acts.append(h('button', { type: 'button', class: own ? 'btn tonal' : 'btn primary', 'data-act': fresh ? 'try-again' : 'resume', onclick: () => void eng.resume(x.id, !!x.heldBy) }, icon(fresh ? 'refresh' : 'play'), t(x.heldBy ? 'downloadNow' : fresh ? 'retry' : 'resume'))); }
    if (['queued', 'metadata', 'downloading', 'checking', 'seeding'].includes(x.state) && eng.can.pause) acts.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'pause', onclick: () => void eng.pause(x.id) }, icon(pauseWords(x).icon), pauseWords(x).label));
    if (x.state !== 'done') acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../downloads/rules').then((m) => m.clockSheet(x)) }, icon('clock'), t('clockTitle')));
    // What the main file is decides the first button: a video or a sound plays in the app, an app installs, an
    // archive opens inside, anything else goes to the system's viewer; «Open with…» offers every app; «Show in
    // folder» shows the folder itself — never a file picker.
    const video = x.files.find((f) => isVideo(f.path) && f.priority > 0) ?? (isVideo(name) ? { index: 0, path: name } : undefined);
    const audio = !video && /\.(mp3|m4a|flac|ogg|opus|wav|aac)$/i.test(x.files.find((f) => f.priority > 0)?.path ?? name);
    const mainPath = mainFilePath(x);
    const isApk = /\.(apk|apks|xapk|apkm)$/i.test(mainPath || name);
    const ready = x.readyFile !== undefined && x.readyFile >= 0;
    // (PLY2: a video whole on disk says «Play» — a stopped torrent's too — and plays from the disk.)
    const whole = !!video && (x.state === 'done' || ('size' in video && video.size > 0 && video.done >= video.size));
    // (On a phone the strip on top — readyStrip.ts — is that button already.)
    const pc = document.documentElement.classList.contains('pc'); const strip = readyEl(x);
    if (video && (eng.streamUrl || whole) && (pc || strip.hidden || !(whole || ready))) acts.append(h('button', { type: 'button', class: whole || ready ? 'btn primary' : 'btn tonal', onclick: () => void import('./player').then((m) => m.playTaskFile(x, ready ? x.readyFile! : video.index)).catch((e) => toast(String(e.message ?? e), 'error')) }, icon('play'), t(whole ? 'play' : ready ? 'readyToPlay' : 'stream')));
    if (x.state === 'done' && eng.open) {
      if (audio && mainPath) acts.append(h('button', { type: 'button', class: 'btn primary', onclick: () => void import('./player').then((m) => m.playTaskFile(x, x.files[0]?.index ?? 0)).catch((e) => toast(String(e.message ?? e), 'error')) }, icon('play'), t('play')));
      else if (isApk && nativePlatform() === 'android' && mainPath) acts.append(h('button', { type: 'button', class: 'btn primary', onclick: () => void import('./apk').then((m) => m.installSheet(mainPath)) }, icon('apps'), t('install')));
      else if (!video) acts.append(h('button', { type: 'button', class: 'btn primary', onclick: () => void eng.open!(x.id).catch((e) => toast(String((e as Error).message ?? e) === 'notFound' ? t('fileGone') : String((e as Error).message ?? e), 'error')) }, icon('external'), t('open')));
      if (nativePlatform() === 'android' && mainPath) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void (ktPlugin() as unknown as { openChooser?(o: { path: string; title: string }): Promise<void> } | null)?.openChooser?.({ path: mainPath, title: name }).catch((e) => toast(String((e as Error).message ?? e) === 'notFound' ? t('fileGone') : String((e as Error).message ?? e), 'error')) }, icon('external'), t('openWith')));
      acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('./folder').then((m) => m.showInFolder(x)) }, icon('folder'), t('showInFolder')));
    }
    // (Renamed — the extension too — once it is here: the file on disk follows.)
    // (A phone shows the few used often, an icon over its word; renaming, checking, converting are in its ⋮ menu alone.)
    if (pc && x.state === 'done' && eng.rename) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('./folder').then((m) => m.renameSheet(x)) }, icon('pen'), t('rename')));
    if (pc && x.state === 'done' && x.dir && !x.dir.startsWith('content:') && x.kind !== 'torrent') {
      const fp = x.kind === 'video' && mainPath ? mainPath : `${x.dir.replace(/[\\/]$/, '')}/${name}`;
      acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../downloads/prism').then((m) => m.verifySheet(fp)) }, icon('check'), t('verifyTitle')));
      void import('./convert').then((m) => { if (m.canConvert() && m.kindOf(fp)) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.convertSheet(fp, 'convert') }, icon('convert'), t('convertTitle')), h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.convertSheet(fp, 'shrink') }, icon('archive'), t('shrinkTitle'))); });
    }
    if (pc && x.state === 'done' && x.kind !== 'torrent' && x.dir && !x.dir.startsWith('content:') && isArchiveName(name) && canArchive()) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('./archiveBrowse').then((m) => m.browseArchive(`${x.dir.replace(/[\\/]$/, '')}/${name}`)) }, icon('folder'), t('archiveBrowse')));
    // (Shared to another app — Android's share sheet —, the page it came from opened again, a note of one's own.)
    if (x.state === 'done' && mainPath) void import('../ui/shareMany').then((m) => { if (m.canShareFiles()) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.shareFiles([mainPath]).catch((e) => toast(String((e as Error).message ?? e), 'error')) }, icon('share'), t('share'))); });
    if (x.state === 'done' && x.dir && !x.dir.startsWith('content:')) void import('../downloads/wifishare').then((m) => { if (m.canShareWifi()) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void m.shareWifiSheet([x]) }, icon('wifi'), t('wifiShare'))); });
    { const ref = x.source.headers?.Referer ?? x.source.headers?.referer; if (ref && /^https?:/.test(ref)) acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../browser').then((m) => m.openBrowser(ref)) }, icon('globe'), t('openSourcePage'))); }
    acts.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => void import('../downloads/extras').then((m) => { const sh = openSheet(t('taskNote'), t('close')); const area = h('textarea', { class: 'text-input', rows: '3', dir: 'auto', value: m.noteOf(x.id), placeholder: t('taskNoteHint') }) as HTMLTextAreaElement; area.value = m.noteOf(x.id); sh.body.append(area); sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: () => { m.setNote(x.id, area.value); sh.close(); toast(t('saved')); } }, icon('check'), t('save'))); }) }, icon('pen'), t('taskNote')));
    if (canGetSubs(x)) acts.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'getsubs', onclick: () => void import('./videoSubs').then((m) => m.getSubsSheet(x)) }, icon('subtitles'), t('vpGetSubs')));
    // (A show's episode or film: back to its page.)
    { const go = showRoute(x.meta); if (go) acts.append(h('button', { type: 'button', class: 'btn tonal', 'data-act': 'show', onclick: () => navigate(go) }, icon('tv'), t('dlGoToShow'))); }
    acts.append(h('button', { type: 'button', class: 'btn text danger', onclick: () => void import('./downloadsMenu').then((m) => m.removeSheet([x], leave)) }, icon('trash'), t('removeTask')));
    const files = x.files.length > 1 || (x.files.length === 1 && x.kind === 'torrent') ? filesEl(x) : null;
    const panel = h('section', { class: 'card kt-panel' },
      x.kind !== 'torrent' ? h('div', { class: 'kt-conn' }, h('div', { class: 'kt-ph' }, t('connectionsTitle')), lanes(x)) : null,
      speedChart(hst, x));
    body.replaceChildren(strip, hero, h('section', { class: 'card' }, meter(x, body.querySelector('.kt-meter')), fileMap(x), tidyLine(x, draw), missedNote(x), extrasNote(x) ? h('p', { class: 'src kt-said' }, icon('info'), ' ', extrasNote(x)) : null, liveNote(x) ? h('p', { class: 'src kt-said' }, icon('info'), ' ', liveNote(x)) : null, x.state === 'failed' && x.error ? h('div', { class: 'plan-note bad task-error' }, h('p', { class: 'err-line', dir: 'auto' }, x.kind === 'video' ? failureOf(x.error, 'video')?.text ?? errorText(x.error) : errorText(x.error)), (x.kind === 'video' || plainEngineError(x.error)) && !hideRaw(x.error) ? h('p', { class: 'err-raw src', dir: 'ltr' }, x.error) : null, /^HTTP (401|403|410)$/.test(x.error) && x.kind === 'http' ? h('span', { class: 'err-actions expired-acts' },
        h('small', { class: 'src' }, t('errExpiredHint')),
        h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'relink', onclick: () => void import('../browser').then((m) => m.relinkFromBrowser(x)) }, icon('globe'), t('relinkBrowser')),
        h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'paste', onclick: () => void import('./downloadsMenu').then((m) => m.newUrlSheet(x)) }, icon('link'), t('newUrl'))) : x.error === 'noFolderAccess' ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('./folderAccess').then(async (m) => { if (await m.ensureFolderAccess(x.dir)) await getEngine().resume(x.id).catch(() => undefined); }) }, icon('key'), t('folderFix')) : (x.error === 'page' || (isCut(x.error) && !CERT.test(x.error))) && x.source.url ? h('button', { type: 'button', class: 'btn tonal small', onclick: () => void import('../browser').then((m) => m.openBrowser(x.source.url!)) }, icon('globe'), t('openInBrowser')) : remedies(x)) : null, hlsLine, limitRow, acts),
      panel, (x.kind === 'torrent' ? swarmEl() : null) ?? h('span'), files ?? h('span'), (x.kind === 'http' ? relinkCard(x) : null) ?? h('span'), h('section', { class: 'card' }, h('h3', null, t('infoTitle')), infoList(x, torEngineInfo(x))), (x.kind === 'video' && ktPlugin() ? commandCard(x) : null) ?? h('span'), h('section', { class: 'card' }, h('h3', null, t('logTitle')), logList(hst)));
  };
  // (The files' card: made once and kept, so a search typed or a folder opened survives the redraws.)
  let filesBox: FilesCard | undefined;
  function filesEl(x: Task): HTMLElement { if (!filesBox) filesBox = filesCard(x, eng, { open: filesOpen, onToggle: (o) => { filesOpen = o; }, browse: (path) => void import('./archiveBrowse').then((m) => m.browseArchive(path)), play: (i) => void import('./player').then((m) => m.playTaskFile(task ?? x, i)).catch((er) => toast(String(er.message ?? er), 'error')) }); else filesBox.update(x); return filesBox.el; }
  // (DL1-A) The strip of what can be watched now, at the very top: made once, so «N episodes ready» stays open.
  let ready: ReadyStrip | undefined;
  function readyEl(x: Task): HTMLElement { if (!ready) ready = readyStrip(x); else ready.update(x); return ready.el; }
  // (The swarm's card: made once and kept across redraws — it refreshes itself.)
  let swarm: ReturnType<typeof swarmCard> | undefined;
  function swarmEl(): HTMLElement | null { if (swarm === undefined) swarm = swarmCard(id, eng); return swarm?.el ?? null; }
  const off = eng.onChange((ts) => { const found = ts.find((x) => x.id === id); if (!found) { if (task) leave(); return; } task = found; draw(); });
  root.dispose = () => { off(); swarm?.dispose(); };
  return root;
}
/** A download's error in words: «page» is the site's page sent instead of the file (its check, a sign-in). */
/** A connection the server cut (as sites behind a visitor check do to apps they have not seen pass it). */
export const isCut = (e: string): boolean => /connection reset|reset by peer|closed early|unexpected end of stream|broken pipe|handshake|ssl/i.test(e);
/** «Get a new link by itself»: off by default; only for a download caught in the app's browser (its way is known). */
function relinkCard(x: Task): HTMLElement {
  const has = !!trailOf(x); const on = has && autoRelinkOn(x.id);
  const box = h('input', { type: 'checkbox', checked: on, disabled: !has, 'data-act': 'auto-relink', onchange: (e: Event) => { setAutoRelink(x.id, (e.target as HTMLInputElement).checked); if ((e.target as HTMLInputElement).checked && expired(x)) replayTrail(x); } });
  return h('section', { class: 'card relink-card' }, h('label', { class: 'row switch-row' }, h('span', null, t('autoRelink'), h('small', { class: 'src' }, has ? t('autoRelinkHint') : t('autoRelinkNoWay'))), box));
}
/** A video download's exact yt-dlp command (its last attempt), and the reader's own arguments added to the next
 *  one — «edit and try again» (OmniGet's command record). */
function commandCard(x: Task): HTMLElement {
  const p = ktPlugin() as unknown as { videoCommand(o: { id: string }): Promise<{ command: string; extraArgs: string }>; videoExtraArgs(o: { id: string; extraArgs: string }): Promise<void> } | null;
  const pre = h('pre', { class: 'files-text cmd-text', dir: 'ltr' }, '…'); const extra = h('input', { type: 'text', dir: 'ltr', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: '--cookies-from-browser chrome  --proxy socks5://…' }) as HTMLInputElement;
  void p?.videoCommand({ id: x.id }).then((r) => { pre.textContent = r.command || t('cmdNone'); extra.value = r.extraArgs; }).catch(() => { pre.textContent = t('cmdNone'); });
  const card = h('section', { class: 'card cmd-card' }, h('h3', null, t('cmdTitle')), pre,
    h('label', { class: 'field' }, h('span', null, t('cmdExtra')), extra), h('p', { class: 'hint' }, t('cmdExtraHint')),
    h('div', { class: 'row-actions wrap' },
      h('button', { type: 'button', class: 'btn tonal small', onclick: () => void navigator.clipboard?.writeText(pre.textContent ?? '').then(() => toast(t('copied'))) }, icon('copy'), t('copy')),
      h('button', { type: 'button', class: 'btn primary small', onclick: async () => { try { await p?.videoExtraArgs({ id: x.id, extraArgs: extra.value.trim() }); await getEngine().resume(x.id); toast(t('cmdRetrying')); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } } }, icon('refresh'), t('cmdRetry'))));
  return card;
}
/** The rest of the failures classified, each with the one thing that mends it (OmniGet's root-cause buttons):
 *  no room → the storage analyzer or another folder; busy (429 / 5xx) → tried again after a wait; a name the
 *  network will not resolve, or an unreachable site → tried through the resolver (DoH); a cut-short file → tried again. */
function remedies(x: Task): HTMLElement | null {
  const e = x.error ?? ''; const eng = getEngine(); const again = (label: string) => h('button', { type: 'button', class: 'btn tonal small', onclick: () => void eng.resume(x.id).catch(() => undefined) }, icon('refresh'), label);
  if (failureOf(e, x.kind)?.step === 'update') return h('span', { class: 'err-actions' }, h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'update-ytdlp', onclick: () => void import('../video/updateAsk').then((m) => m.updateAndSay(true)).then(() => eng.resume(x.id)).catch(() => undefined) }, icon('refresh'), t('videoUpdate')));
  if (failureOf(e, x.kind)?.noRetry) return null;
  if (/ENOSPC|No space|noSpace|disk full|not enough (disk )?space|os error 112/i.test(e)) return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, t('errNoSpaceHint')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/files?c=storage') }, icon('chart'), t('filesAnalyzer')), h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/settings/downloads') }, icon('folder'), t('changeFolder')));
  if (/^HTTP (429|50\d)$/.test(e)) { const wait = /429/.test(e) ? 60 : 20; const b = again(t('errRetryIn', { s: localDigits(wait) })); setTimeout(() => { if (b.isConnected) b.click(); }, wait * 1000); return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, t('errBusyHint')), b); }
  if (/UnknownHost|Unable to resolve|ENETUNREACH|EHOSTUNREACH|No address|timed out|Connection refused|incomplete/i.test(e)) return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, /incomplete/i.test(e) ? t('errIncompleteHint') : t('errNetHint')), ...(/UnknownHost|Unable to resolve|No address/i.test(e) && getSettings().doh === 'off' ? [h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/settings/downloads') }, icon('globe'), t('errTurnOnDoh'))] : []));
  // (0.21 P9: a certificate the engine refused: aria2 checks certificates for every download at once — its manual has no
  // per-download check-certificate — so it cannot be skipped for one; the way out offered is the browser, where the reader
  // sees the warning and decides.)
  if (CERT.test(e) && x.kind === 'http') return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, t('errCertHint')), ...(x.source.url ? [h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'cert-browser', onclick: () => void import('../browser').then((m) => m.openBrowser(x.source.url!)) }, icon('globe'), t('openInBrowser'))] : []));
  if (/DNS over HTTPS:/.test(e)) return h('span', { class: 'err-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => navigate('/settings/privacy') }, icon('globe'), t('errDohSettings')));
  // (A DRM-protected lecture or stream: nothing to retry; the app does not go around protection.)
  if (/DRM|drm:|SAMPLE-AES|Widevine|protected/i.test(e)) return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, t('errDrmHint')));
  // (An HLS stream whose sound is a separate rendition, or whose init section changes: refused, never a silent or broken file.)
  if (/separate audio rendition|init section changes/i.test(e)) return h('span', { class: 'err-actions' }, h('small', { class: 'src' }, t('errHlsSplitHint')));
  if (/^HTTP 4(04|10)$/.test(e)) return null;
  return null;
}
export const errorText = (e: string): string => (plainEngineError(e) ?? (e === 'page' ? t('errPage') : e === 'noFolderAccess' ? t('errNoFolderAccess') : isCut(e) ? `${e} — ${t('errCut')}` : e));


/** (AN3) The folder layout's line on a show's download: where it was placed (with Undo), or that it waits for its
 *  seeding to end (with «Stop seeding and tidy now»). Nothing when there is no layout or nothing to say. */
function tidyLine(x: Task, redraw: () => void): HTMLElement | null {
  if (!layoutNow() || !tidyable(x) || tidyOff()) return null;
  const rec = tidiedOf(x.id);
  if (rec && !rec.undone && rec.items.length) {
    const folder = rec.dest ?? '';
    return h('div', { class: 'plan-note tidy-line' }, icon('folder'), h('span', { class: 'grow', dir: 'auto' }, t('dlPlacedIn', { folder })),
      h('button', { type: 'button', class: 'btn text small', onclick: () => void undoTidy(x.id).then((n) => { toast(t('dlMoveUndone', { n: localDigits(n) })); redraw(); }) }, t('undo')));
  }
  if (!rec && x.state === 'seeding') return h('div', { class: 'plan-note tidy-line' }, icon('folder'), h('span', { class: 'grow' }, t('dlTidyAfterSeed')),
    h('button', { type: 'button', class: 'btn tonal small', onclick: () => void stopSeedingAndTidy(x).then((r) => { if (r) toast(t('dlPlacedIn', { folder: r.dest ?? '' })); redraw(); }) }, t('dlTidyNow')));
  return null;
}
