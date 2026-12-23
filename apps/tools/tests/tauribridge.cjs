// The Tauri shell's bridge (desktop-tauri/bridge.js) against the Electron one (tests/support/electron-preload.cjs (frozen)): the ported
// methods have the same names and send the same arguments (kt:xyz → the command kt_xyz), nothing outside the slice
// is there, bytes come back as an ArrayBuffer, errors as Errors, the kt:tasks / kt:engineState events reach onTasks
// and the kt:engine-state DOM event; every command the bridge calls is registered in main.rs with the argument names
// the bridge sends; and the self-test script (desktop-tauri/selftest.js) is inert without its settings and passes /
// fails as it should against a fake bridge. Since stage P3 also the shell's own methods (the Files page's jobs —
// filesJob, filesCancel, filesAnswer, onFilesJob —, which the preload does not have) and their kt:files event; the
// commands are looked for in every file of src-tauri/src. Plain node.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Module = require('node:module');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
// (Sources read for the checks below: their line endings made \n once here, so a Windows checkout — CRLF — reads alike. KT_TAURIBRIDGE_SRC points the
//  reads at another copy of apps/tools, such as a CRLF copy that proves it.)
const SRCROOT = process.env.KT_TAURIBRIDGE_SRC || ROOT;
const readText = (p) => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');
const SLICE = ['retryEngine', 'add', 'pause', 'resume', 'remove', 'setFiles', 'setUrl', 'move', 'setLimits', 'configure', 'torrentInfo', 'rename', 'list', 'defaultDir', 'roots', 'listDir', 'pathInfo', 'exists', 'siblings', 'readFile', 'writeText', 'writeTemp', 'writeTempBytes', 'removeFile', 'hashFile', 'openPath', 'openExternal', 'open', 'pickDir', 'pickFile', 'saveText', 'clipboardText', 'http', 'checkUpdate', 'deletePath', 'archiveFree', 'fontDirs', 'fontIndex', 'megaDecrypt', 'screenFontAdd', 'screenFontRemove', 'titleBar',
  'archiveList', 'archiveExtract', 'archiveTest', 'archiveCreate', 'archiveRestore', 'archiveExisting', 'archiveCancel', 'archivePreflight', 'archiveShelf', 'archiveJob', 'setDoh', 'dohProbe', 'dohStatus', 'dohUsed', 'installUpdate', 'appIcon',
  // (Stage P4.)
  'streamUrl', 'streamDone', 'streamStats', 'fileUrl', 'audioUrl', 'videoUrl', 'proxyUrl',
  // (0.21 P8: another program as the player — extplayer.rs, the relay in streamserver.rs.)
  'relayOpen', 'relayClose', 'relayStatus', 'extPlayers', 'extPlayerChoose', 'extPlayerArgs', 'extPlayerForget', 'extPlayerDropSub', 'extPlayerStart', 'extPlayerStatus', 'extPlayerStop',
  // (Stage P6: desktop.rs.)
  'desktopPrefs', 'mini', 'registerMagnet', 'captureUrl', 'siteWindow',
  // (Stage P7: browser.rs.)
  'browse',
  // (Stage P8: lanshare.rs.)
  'shareWifi', 'shareWifiStop', 'shareWifiStatus', 'localApi', 'avScan', 'avAvailable',
  // (Stage P5: the video tools.)
  'videoInfo', 'videoReady', 'isVideoHost', 'videoVersion', 'videoRollback', 'videoUpdate', 'videoBinary', 'videoCookies', 'galleryList', 'galleryReady', 'ffmpegAvailable', 'ffmpeg', 'ffmpegCancel', 'ffprobe',
  'packStatus', 'packInstall', 'packCancel', 'packRemove',
  // (Screen translator: screentr.rs.)
  'screenConfig', 'screenStatus', 'screenAction', 'screenJob', 'screenRegion', 'screenClose', 'screenOcrLangs', 'screenCaptionSize'];
// (The preload's channel → this shell's command, where the name is not kt:xyz → kt_xyz.)
const RENAMED = { titleBar: 'kt_title_bar' };
// (The Tauri shell's own: no channel in the preload; the page uses them where they are.)
const OWN = { filesJob: ['kt_files_job', ['o']], filesCancel: ['kt_files_cancel', ['o']], filesAnswer: ['kt_files_answer', ['o']],
  updateDownload: ['kt_update_download', ['o']], updateInstall: ['kt_update_install', []], homeDir: ['kt_home_dir', []], filesRoots: ['kt_files_roots', []], filesStat: ['kt_files_stat', ['o']], writeBytes: ['kt_write_bytes', ['o']], filesMkdir: ['kt_files_mkdir', ['o']], filesRename: ['kt_files_rename', ['o']], videoJsRuntime: ['kt_video_js_runtime', []],
  // (What the in-app browser keeps: the choices for sites, bookmarks, history — browserstore.rs.)
  browserData: ['kt_browser_data', ['o']],
  // (Tools 0.21: fast file search — filesearch.rs.)
  fileSearchStatus: ['kt_fsearch_status', []], fileSearch: ['kt_fsearch_query', ['o']], filesIndex: ['kt_fsearch_ask', ['o']], fileSearchAdd: ['kt_fsearch_add', ['o']], fileSearchRemove: ['kt_fsearch_remove', ['o']],
  fileSearchExclude: ['kt_fsearch_exclude', ['o']], fileSearchRebuild: ['kt_fsearch_rebuild', []], fileSearchForget: ['kt_fsearch_forget', []], fileSearchPause: ['kt_fsearch_pause', ['o']],
  // (0.21, device battery: battery.rs.)
  batteryList: ['kt_battery_list', []], batteryRefresh: ['kt_battery_refresh', ['o']], batterySettings: ['kt_battery_settings', ['o']],
  // (0.21 W2: the battery history, battery.rs.)
  batteryHistory: ['kt_battery_history', ['o']], batteryHistoryClear: ['kt_battery_history_clear', ['o']],
  // (0.21 W3: device definitions and «Teach me this device», batdefs.rs.)
  batteryDefs: ['kt_battery_defs', []], batteryDefImport: ['kt_battery_def_import', ['o']], batteryDefExport: ['kt_battery_def_export', ['o']], batteryDefRemove: ['kt_battery_def_remove', ['o']], batteryDefSet: ['kt_battery_def_set', ['o']],
  batteryTeachList: ['kt_battery_teach_list', []], batteryTeachStart: ['kt_battery_teach_start', ['o']], batteryTeachStop: ['kt_battery_teach_stop', []], batteryTeachState: ['kt_battery_teach_state', []],
  batteryTeachMark: ['kt_battery_teach_mark', ['o']], batteryTeachSave: ['kt_battery_teach_save', ['o']], batteryTeachClose: ['kt_battery_teach_close', ['o']],
  // (0.21 W4: «Report a device», batreport.rs.)
  batteryReport: ['kt_battery_report', []],
  // (0.21, device battery piece 3: connecting Bluetooth devices, battery.rs.)
  btList: ['kt_bt_list', []], btScan: ['kt_bt_scan', ['o']], btAct: ['kt_bt_act', ['o']], btOpenSettings: ['kt_bt_settings', []],
  // (0.21, piece S1: the system on the taskbar, battery.rs.)
  sysmonProbe: ['kt_sysmon_probe', []],
  // (Tools 0.24, Capture: the editor's clips — vtburn.rs; the app's own GIF encoder — vtgif.rs; the High-quality GIF add-on — vtgifpack.rs.)
  burn: ['kt_burn', ['o']], burnCancel: ['kt_burn_cancel', ['id']], burnEncoders: ['kt_burn_encoders', []],
  gif: ['kt_gif', ['o']], gifStills: ['kt_gif_stills', ['o']], gifCancel: ['kt_gif_cancel', ['id']],
  gifAddon: ['kt_gif_addon', ['o']], gifAddonCancel: ['kt_gif_addon_cancel', ['id']], gifAddonStatus: ['kt_gif_addon_status', []],
  // (The Manga section's engine and a site's page: manga.rs.)
  mangaStart: ['kt_manga_start', ['o']], mangaStop: ['kt_manga_stop', ['o']], mangaPage: ['kt_manga_page', ['o']], mangaPageClose: ['kt_manga_page_close', []],
  mangaJobAdd: ['kt_manga_job_add', ['o']], mangaJobPause: ['kt_manga_job_pause', ['o']], mangaJobResume: ['kt_manga_job_resume', ['o']], mangaJobRemove: ['kt_manga_job_remove', ['o']], mangaJobList: ['kt_manga_job_list', []],
  // (FONTNET-E: fetched fonts installed for this Windows account — fontinstall.rs.)
  videoArchive: ['kt_video_archive', ['o']], videoSubs: ['kt_video_subs', ['o']],
  fontInstall: ['kt_font_install', ['o']], fontUninstall: ['kt_font_uninstall', ['o']], fontInstalled: ['kt_font_installed', ['o']],
  // (FONTNET-G: a source's check page in a window of its own whose downloads the app picks up — fontwindow.rs.)
  fontWindow: ['kt_font_window', ['o']], fontWindowFiles: ['kt_font_window_files', ['o']], fontWindowGo: ['kt_font_window_go', ['o']], fontWindowClear: ['kt_font_window_clear', ['o']],
  // (PC mpv, Windows: mpvwin.rs — the Android plugin's mpv methods with the same objects, src/player/mpv.ts.)
  mpvAvailable: ['kt_mpv_available', []], mpvOpen: ['kt_mpv_open', ['o']], mpvCommand: ['kt_mpv_command', ['o']], mpvFontRemove: ['kt_mpv_font_remove', ['name']], mpvSet: ['kt_mpv_set', ['o']], mpvGet: ['kt_mpv_get', ['o']],
  mpvClose: ['kt_mpv_close', []], mpvTimeRate: ['kt_mpv_time_rate', ['o']], mpvShot: ['kt_mpv_shot', ['o']], mpvFrame: ['kt_mpv_frame', ['o']], mpvRect: ['kt_mpv_rect', ['o']], mpvBox: ['kt_mpv_box', ['o']], mpvStill: ['kt_mpv_still', ['o']], mpvBg: ['kt_mpv_bg', ['o']], mpvAudioDevices: ['kt_mpv_audio_devices', []], mpvLog: ['kt_mpv_log', []], mpvPipEnter: ['kt_mpv_pip_enter', ['o']], mpvPipExit: ['kt_mpv_pip_exit', ['o']], mpvPipFullscreen: ['kt_mpv_pip_fullscreen', []], mpvMonitors: ['kt_mpv_monitors', []], mpvWindowFront: ['kt_mpv_window_front', []],
  // (A saved frame under the download folder, and shown in its folder: commands.rs kt_save_bytes / kt_reveal_path.)
  saveBytes: ['kt_save_bytes', ['o']], lastCrash: ['kt_last_crash', []], revealPath: ['kt_reveal_path', ['p']],
  // (The player's subtitles window: subpop.rs.)
  subpopOpen: ['kt_subpop_open', []], subpopClose: ['kt_subpop_close', []], subpopPush: ['kt_subpop_push', ['cue']], subpopIsOpen: ['kt_subpop_is_open', []], subpopReady: ['kt_subpop_ready', []], subpopSize: ['kt_subpop_size', ['o']],
  // (SVP: svp.rs.)
  svpStatus: ['kt_svp_status', []], svpLaunch: ['kt_svp_launch', []], svpEnsureRunning: ['kt_svp_ensure_running', []], svpApply: ['kt_svp_apply', ['o']],
  // (The music engine: mpvwin.rs → music.rs.)
  musicPlay: ['kt_music_play', ['o']], musicCommand: ['kt_music_command', ['o']], musicStop: ['kt_music_stop', []],
  // (The phone remote and the LAN finder: remote.rs.)
  remote: ['kt_remote', ['o']], remotePush: ['kt_remote_push', ['o']], lanIdentity: ['kt_lan_identity', []], lanFind: ['kt_lan_find', ['o']],
  // (Temporary files: tempfiles.rs; the connection check: commands.rs.)
  tempUsage: ['kt_temp_usage', []], tempClear: ['kt_temp_clear', []], tempDrop: ['kt_temp_drop', ['p']], copyFile: ['kt_copy_file', ['p']], netCheck: ['kt_net_check', []],
  // (Settings → Window and the tray, the link scheme, the app's memory: winextras.rs; the player on the taskbar and the
  // system's media controls: playbar.rs; Discord: discord.rs.)
  winPrefs: ['kt_win_prefs', ['o']], scheme: ['kt_scheme', ['o']], procMemory: ['kt_proc_memory', []],
  playbar: ['kt_playbar', ['o']], playbarArt: ['kt_playbar_art', ['o']], /* (the taskbar menu: jumplist.rs) */ jumpList: ['kt_jump_list', ['o']], discord: ['kt_discord', ['o']],
  // (Casting to a television: castlink.rs over kt-core's cast/.)
  cast: ['kt_cast', ['o']] };
// (The shell's own events: no channel in the preload.)
const OWN_EVENTS = ['notes', 'onFilesJob', 'onBattery', 'onBt', 'onShell', 'onMpv', 'onSubpopCue', 'onSubpopReady', 'onSubpopClosed', 'onMusic', 'onRemote', 'onRemotePair', 'onWinPrefs', 'onWindowActivity', 'onPlaybar', 'onMangaJob'];   // (onShell: DL1-C's tray actions, close note and question.)
// (Preload methods the Tauri bridge has none of. Empty since Tools 0.21 P11 ported the safe-extraction engine —
// archivePreflight, archiveShelf, archiveJob: extractcmds.rs over kt-core's extractjob.rs —; kept so a new Electron-only
// call has to be named here.)
const ELECTRON_ONLY = [];
const BOOT = ['platform', 'available', 'reason', 'os', 'ready', 'onTasks', 'onTitleBarState', 'onArchiveProgress', 'onUpdateProgress', 'onHotkeyAdd', 'onOpenTask', 'onBrowser', 'onFfmpegProgress', 'onPackProgress', 'onScreenCaption'];
const snake = (ch) => ch.replace(/^kt:/, 'kt_').replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());

// --- Electron's preload, with a fake electron that records each invoke.
let eCalls = [];
function loadPreload() {
  let exposed = null;
  const fake = {
    // (Only kurokawaTools: the preload also exposes kurokawaHandover since P9.)
    contextBridge: { exposeInMainWorld: (_n, o) => { if (_n === 'kurokawaTools') exposed = o; } },
    ipcRenderer: { invoke: (ch, ...a) => { eCalls.push({ ch, a }); return Promise.resolve(ch === 'kt:state' ? {} : null); }, on() {}, removeListener() {} },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : orig.call(this, req, ...rest); };
  global.window = { dispatchEvent() {}, addEventListener() {} };
  try { require(path.join(ROOT, 'tests', 'support', 'electron-preload.cjs')); } finally { Module._load = orig; }
  return exposed;
}

// --- the Tauri bridge, in a context with a fake window.__TAURI__.
let tCalls = []; let reply = () => null; let listeners = {}; let dispatched = [];
class FakeCustomEvent { constructor(type, o) { this.type = type; this.detail = o && o.detail; } }
function loadBridge(boot) {
  const window = {
    __TAURI__: {
      core: { invoke: (cmd, args) => { tCalls.push({ cmd, args }); return Promise.resolve().then(() => reply(cmd, args)); } },
      event: { listen: (name, fn) => { (listeners[name] = listeners[name] || []).push(fn); return Promise.resolve(() => { listeners[name] = listeners[name].filter((f) => f !== fn); }); } },
    },
    dispatchEvent: (e) => { dispatched.push(e.type); return true; },
  };
  if (boot) window.__KT_BOOT__ = boot;
  const ctx = vm.createContext({ window, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array, JSON, CustomEvent: FakeCustomEvent });
  vm.runInContext(readText(path.join(SRCROOT, 'desktop-tauri', 'bridge.js')), ctx, { filename: 'bridge.js' });
  return window;
}

(async () => {
  const pre = loadPreload();
  assert.ok(pre, 'preload exposed nothing');
  const win = loadBridge({ os: 'linux', arch: 'x64' });
  const kt = win.kurokawaTools;
  assert.ok(kt, 'bridge defined no window.kurokawaTools');

  // Names: the slice and the boot-safe ones, every one of them a name the preload has; nothing else.
  const keys = Object.keys(kt).sort();
  assert.deepEqual(keys, [...new Set([...SLICE, ...BOOT, ...Object.keys(OWN), ...OWN_EVENTS])].sort(), 'bridge methods ≠ slice + boot-safe + own');
  for (const k of keys) assert.ok(k in pre || k in OWN || OWN_EVENTS.includes(k), `${k} is not in the frozen electron preload`);
  for (const k of [...Object.keys(OWN), ...OWN_EVENTS]) assert.ok(!(k in pre), `${k} is the Tauri shell's own, not the preload's`);
  assert.equal(kt.platform, 'desktop');
  assert.equal(kt.available, false);
  assert.equal(kt.reason, '');
  assert.equal(kt.os, 'linux');
  // (Every channel of the preload is here now — the screen translator's 8 were the last.)
  for (const k of Object.keys(pre)) assert.ok(k in kt || ELECTRON_ONLY.includes(k), `${k} is in the frozen electron preload but not in the bridge`);
  for (const k of ELECTRON_ONLY) assert.ok(k in pre && !(k in kt), `${k} is Electron-only: in the preload, not in the bridge`);

  // Arguments: each slice method sends what the preload sends, under the command named after its channel.
  const samples = {
    retryEngine: [], add: [{ source: { url: 'https://x.org/a.bin', headers: { Referer: 'https://x.org/' } }, dir: '/d', name: 'a.bin', connections: 4, meta: { title: 'A' } }], pause: ['t1'], resume: ['t1'], remove: ['t1', true],
    setFiles: ['t1', [1, 0, 2]], setUrl: ['t1', 'https://x.org/b.bin'], move: ['t1', -1], setLimits: [{ down: 1048576, up: 0 }], configure: [{ maxConnections: 8, seed: false }],
    torrentInfo: [{ magnet: 'magnet:?xt=urn:btih:abc' }], rename: [{ id: 't1', name: 'b.mkv' }],
    list: [], defaultDir: [], roots: [], listDir: ['/x'], pathInfo: ['/x/a.mkv'], exists: [['/a', '/b']], siblings: ['/x/a.mkv'], readFile: ['/x/a.ass'],
    writeText: [{ path: '/x/a.ass', text: 'نص' }], writeTemp: ['a.ass', 'text'], writeTempBytes: [{ name: 'f.ttf', b64: 'AAEC', sub: 'fonts' }], removeFile: ['/x/a'],
    hashFile: ['/x/a'], openPath: ['/x/a'], openExternal: ['https://example.org/'], open: ['t1', -1], pickDir: [], pickFile: [{ multiple: true, filters: [{ name: 'Subs', extensions: ['ass', 'srt'] }] }],
    saveText: [{ name: 'a.txt', text: 't' }], clipboardText: [], http: [{ url: 'https://example.org/', method: 'POST', headers: { a: 'b' }, body: 'x', binary: true, noRedirect: true, maxBytes: 65536 }], checkUpdate: [{ beta: false }],
    deletePath: ['/x/a.mkv'], archiveFree: [{ dir: '/x' }], fontDirs: [], fontIndex: [['/usr/share/fonts', '/home/u/.fonts']], megaDecrypt: [{ path: '/x/a.mp4', key: 'abc_-' }],
    screenFontAdd: [{ name: 'a.ttf', b64: 'AAEC' }], screenFontRemove: [{ path: '/d/screen-fonts/1-a.ttf' }], titleBar: [{ own: true, act: 'maximize' }],
    archiveList: [{ path: '/x/a.7z', password: 'p' }], archiveExtract: [{ id: 'a1', path: '/x/a.zip', dest: 'cache:', only: ['d/', 'e.txt'], replace: 'both' }], archiveTest: [{ id: 'a2', path: '/x/a.7z', password: 'p' }],
    archiveCreate: [{ id: 'a3', out: '/x/b.zip', inputs: ['/x/c', '/x/d.txt'] }], archiveRestore: [{ path: '/x/a.zip' }], archiveExisting: [{ dest: '/y', names: ['a', 'b/c'] }], archiveCancel: ['a1'],
    archivePreflight: [{ path: '/x/a.zip', dest: '/y', password: 'p', verify: true, keepFree: 1048576 }], archiveShelf: [{ atStart: true }], archiveJob: [{ id: 'a4', journal: '/x/a.zip.kurokawa-unzip', act: 'restore' }],
    appIcon: [{ set: null }], setDoh: [{ provider: 'mullvad', allowSystem: true }], dohProbe: [], dohStatus: [], dohUsed: [{ hosts: ['files.test'] }], installUpdate: ['https://github.com/o/r/releases/download/tools-v9.9.9/KurokawaTools-9.9.9-win-x64.exe'],
    streamUrl: [{ id: 'g1', fileIndex: 2 }], streamDone: [{ id: 'g1' }], streamStats: [{ id: 'g1' }], fileUrl: ['C:\\v/a b.mkv'], audioUrl: [], videoUrl: [], proxyUrl: [{ url: 'https://h/a.m3u8', headers: { Referer: 'https://h/' } }], relayOpen: [{ url: 'https://h/a.m3u8', headers: { Referer: 'https://h/' }, subs: [{ url: 'https://h/a.ass', name: 'a.ass' }], name: 'Show' }], relayClose: [{ token: 'ab' }], relayStatus: [{ token: 'ab' }], extPlayers: [], extPlayerChoose: [{ title: 'Pick' }], extPlayerArgs: [{ args: '--fs {url}' }], extPlayerForget: [], extPlayerDropSub: [{ path: '/tmp/kt-sub-a.srt' }], extPlayerStart: [{ player: 'mpv', target: 'https://h/a.m3u8', title: 'x', start: 3, subs: [], headers: {}, slang: [], alang: [] }], extPlayerStatus: [{ id: '1' }], extPlayerStop: [{ id: '1' }],
    desktopPrefs: [{ keepAwake: true, whenDone: 'sleep', notifyDone: false, tray: true, hotkeys: { clip: 'CommandOrControl+Shift+V' } }], mini: [{ action: 'auto', on: true }], registerMagnet: [],
    captureUrl: [{ url: 'https://anilist.co/api/v2/oauth/authorize?client_id=1&response_type=token', marker: 'access_token=', title: 'AniList' }], siteWindow: [{ url: 'https://e.org/', title: 'E' }],
    browse: [{ url: 'https://e.org/' }],
    shareWifi: [{ paths: ['/x/a.mkv'], names: ['a.mkv'] }], shareWifiStop: [], shareWifiStatus: [], localApi: [{ on: true, token: 't', port: 8977 }], avScan: [{ cfg: { kind: 'auto' }, file: '/x/a.exe' }], avAvailable: [],
    // (Stage P5.)
    videoInfo: [{ url: 'https://www.youtube.com/watch?v=x', playlist: true, cookiesFromBrowser: 'firefox' }], videoCookies: [{ op: 'save', url: 'https://www.youtube.com/watch?v=x' }], videoReady: [], isVideoHost: ['https://youtu.be/x'], videoVersion: [], videoRollback: [], videoUpdate: [{ changed: true }],
    videoBinary: [{ path: '/opt/yt-dlp' }], galleryList: [{ url: 'https://x.org/g', range: '1-100', cookies: '/c.txt' }], galleryReady: [], ffmpegAvailable: [], ffmpeg: [{ id: 'c1', args: ['-i', '/a.mkv', '/b.mp4'] }],
    ffmpegCancel: ['c1'], ffprobe: ['/a.mkv'], packStatus: [], packInstall: [{ name: 'ffmpeg', url: 'https://x.org/p.gz', sha256: 'ab', version: '7' }], packCancel: ['ffmpeg'], packRemove: ['ffmpeg'],
    // (Screen translator.)
    screenConfig: [{ config: { pcOn: true, pc: { keys: { region: 'Alt+Shift+T' }, tray: true } }, clearFixed: true }], screenStatus: [], screenAction: ['region'], screenJob: [],
    screenRegion: [{ x: 90, y: 90, width: 330, height: 90 }], screenClose: [], screenOcrLangs: [], screenCaptionSize: [{ height: 88 }],
  };
  assert.deepEqual(Object.keys(samples).sort(), [...SLICE].sort());
  const sent = {};
  for (const m of SLICE) {
    eCalls = []; tCalls = [];
    await pre[m](...samples[m]); await kt[m](...samples[m]).catch(() => undefined);
    tCalls = tCalls.filter((c) => c.cmd !== 'kt_state');
    assert.equal(eCalls.length, 1, `${m}: preload calls`); assert.equal(tCalls.length, 1, `${m}: bridge calls`);
    const { ch, a } = eCalls[0]; const { cmd, args } = tCalls[0];
    assert.equal(cmd, RENAMED[m] || snake(ch), `${m}: ${ch} → ${cmd}`);
    assert.deepEqual(JSON.parse(JSON.stringify(Object.values(args))), JSON.parse(JSON.stringify(a)), `${m}: arguments`);
    sent[cmd] = Object.keys(args);
  }

  // The shell's own methods: each one command, its object under «o».
  const ownSamples = { filesJob: { id: 'fj-1', op: 'move', paths: ['/a/x', '/a/D'], dest: '/b', conflict: 'ask' }, filesCancel: { id: 'fj-1' }, filesAnswer: { id: 'fj-1', answer: 'keepAll' }, copyFile: '/a/one b.gif',
    updateDownload: { beta: false }, filesStat: { path: '/a/x' }, writeBytes: { path: '/a/x.png', b64: 'AAEC' }, filesMkdir: { path: '/a/New' }, filesRename: { path: '/a/x', name: 'y' },
    fileSearch: { text: 'report ext:pdf', kinds: ['document'], sizeMin: 1024, sizeMax: 1048576, after: 1700000000000, before: 1800000000000, sort: 'date', desc: true, limit: 500 },
    filesIndex: { what: 'sizes', args: '{"dir":"/a/Videos"}' }, fileSearchAdd: { path: '/a/Videos' }, fileSearchRemove: { path: '/a/Videos' }, fileSearchExclude: { root: '/a/Videos', path: '/a/Videos/old', remove: false }, fileSearchPause: { paused: true, pauseOnBattery: false },
    batteryRefresh: { key: 'hid:046D:C547:s:A1' }, batteryHistory: { key: 'hid:046D:C547:s:A1', range: 'week' }, batteryHistoryClear: { key: 'bt:{A}' }, batterySettings: { set: { names: { 'bt:{A}': 'Desk mouse' }, noQuery: ['hid:1'], background: true, startup: true, thresholds: { 'bt:{A}': 15 } } },
    btScan: { seconds: 20 }, btAct: { op: 'connect', addr: '00:11:22:33:44:55' },
    batteryDefImport: { text: '{"kurokawaDevice":1}', mineFirst: true }, batteryDefExport: { id: 'd1a2b' }, batteryDefRemove: { id: 'd1a2b' }, batteryDefSet: { id: 'd1a2b', on: false, mineFirst: false },
    batteryTeachStart: { id: 'hid:1234:5678:c:x|FF00:0001:1', seconds: 600, o: 'sheet-1a2b' }, batteryTeachClose: { o: 'sheet-1a2b' }, batteryTeachMark: { mark: 'full' }, batteryTeachSave: { level: 0, charging: 1, name: 'Desk pad', kind: 'controller' },
    burn: { id: 'c1-clip', src: '/v/a.mkv', segs: [{ from: 12.5, to: 40 }], out: '/v/a clip.mp4', subs: '/v/a.ass', encoder: 'libx264' }, burnCancel: 'c1-clip',
    gif: { id: 'g1', src: '/v/a.mkv', from: 12.5, to: 16, width: 480, fps: 15, out: '/v/a.gif' }, gifStills: { id: 'g2', frames: ['/t/1.png', '/t/2.png'], delay: 500, out: '/v/s.gif' }, gifCancel: 'g1',
    mangaStart: { ua: 'W/1', version: '0.28.0', code: 28, adult: false }, mangaPage: { url: 'https://site.example/', ua: 'W/1', line: 'site.example wants to see you', waits: true, top: 96 }, mangaStop: { wipe: true },
    mangaJobAdd: { jobs: [{ id: 'w|n:1|en|main' }], order: ['w|n:1|en|main'], options: { atOnce: 2, wifiOnly: false, quiet: false } }, mangaJobPause: { ids: ['a'] }, mangaJobResume: { ids: ['a'] }, mangaJobRemove: { ids: ['a'] },
    gifAddon: { id: 'g3', kind: 'video', src: '/v/a.mkv', from: 12.5, to: 16, quality: 'balanced', loop: 0, out: '/v/b.gif' }, gifAddonCancel: 'g3',
    videoArchive: { op: 'remove', keys: ['youtube:abc'] }, videoSubs: { id: 't1', langs: ['ar'], args: ['--skip-download'] },
    fontInstall: { files: [{ name: 'Alder.ttf', title: 'Alder Made Up', b64: 'AAEC' }] }, fontUninstall: { paths: ['C:\\f\\Alder.ttf'] }, fontInstalled: {},
    browserData: { op: 'rule', site: 'e.org', rule: 'block' },
    fontWindow: { id: 'fw-1', url: 'https://fonts.example.invalid/face/a.htm', title: 'T', hosts: ['fonts.example.invalid'] }, fontWindowFiles: { id: 'fw-1' }, fontWindowGo: { id: 'fw-1', url: 'https://fonts.example.invalid/get/a.ttf' }, fontWindowClear: { id: 'fw-1' } ,
    mpvOpen: { url: 'C:\\v\\a b.mkv', options: { paused: false, start: '12.5', slang: 'ara,ar', 'http-header-fields': 'Referer: https://h/' } }, mpvCommand: { args: ['seek', '12.500', 'absolute'] }, mpvFontRemove: 'Made Up (1).ttf', mpvSet: { name: 'volume', value: '80' },
    mpvGet: { name: 'time-pos' }, mpvTimeRate: { ms: 1000 }, mpvShot: { name: 'Show 01 12.5s.png', subs: true }, mpvFrame: { subs: false, format: 'png' }, mpvPipEnter: { w: 1920, h: 1080 }, mpvPipExit: { show: true }, mpvBox: { left: 10, top: 60, width: 640, height: 360, clipLeft: 10, clipTop: 60, clipWidth: 640, clipHeight: 300, radius: 18, show: true, cssViewW: 1100, cssViewH: 740 }, mpvStill: { path: 'C:\\v\\a b.mkv', px: 240 }, mpvBg: { op: 'set', name: 'pause', value: 'yes' }, mpvRect: { cssLeft: 0, cssTop: 40, cssWidth: 1100, cssHeight: 619, cssViewW: 1100, cssViewH: 740 },
    tempDrop: '/tmp/kurokawa-clip/gif-1', saveBytes: { dir: 'Screenshots/Frieren', name: 'Frieren 01 03.12.500.png', b64: 'AAEC' }, revealPath: '/d/Kurokawa/Screenshots/Frieren/Frieren 01 03.12.500.png',
    subpopPush: { text: 'A line', lang: 'en', paused: false }, subpopSize: { big: true }, svpApply: { target: '48' }, musicPlay: { urls: ['C:\\m\\a.flac', 'C:\\m\\b.flac'], index: 1, volume: 80, replayGain: 'track' }, musicCommand: { op: 'seek', pos: 12.5 },
    remote: { on: true, page: '<!doctype html>' }, remotePush: { state: '{"idle":true}' }, lanFind: { ms: 1500 },
    winPrefs: { onTop: true, pauseMin: false }, scheme: { scheme: 'stremio', on: true }, playbar: { playing: true, title: 'Show 01', pos: 12.5, dur: 1440 }, playbarArt: { rgba: 'AAEC', size: 1 }, jumpList: { groups: [{ title: 'Continue watching', items: [{ title: 'Show', sub: 'Episode 3', link: 'kurokawatools://go/play/anime%3A1/_/3' }] }] }, discord: { appId: '0', presence: null }, cast: { m: 'cast.seek', o: { to: 12.5 } } };
  for (const [m, [cmd, ks]] of Object.entries(OWN)) {
    tCalls = []; await kt[m](ownSamples[m]);
    tCalls = tCalls.filter((c) => c.cmd !== 'kt_state');
    assert.equal(tCalls.length, 1, `${m}: bridge calls`); assert.equal(tCalls[0].cmd, cmd, `${m} → ${cmd}`);
    assert.deepEqual(Object.keys(tCalls[0].args), ks); if (ks.length) assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args[ks[0]])), ownSamples[m], `${m}: what the page gave, under «${ks[0]}»`);
    sent[cmd] = ks;
  }

  // Bytes: an ArrayBuffer whatever the IPC handed back.
  for (const form of [new Uint8Array([1, 2, 3]), [1, 2, 3], new Uint8Array([9, 1, 2, 3]).subarray(1), new Uint8Array([1, 2, 3]).buffer]) {
    reply = (cmd) => (cmd === 'kt_read_file' ? form : null);
    const r = await kt.readFile('/x');
    assert.ok(r instanceof ArrayBuffer || Object.prototype.toString.call(r) === '[object ArrayBuffer]', 'readFile: not an ArrayBuffer');
    assert.deepEqual([...new Uint8Array(r)], [1, 2, 3]);
  }
  // Errors: a command's string error becomes an Error with that message.
  reply = () => Promise.reject('boom');
  await assert.rejects(kt.pathInfo('/x'), (e) => e instanceof Error && e.message === 'boom');
  // State: ready() asks once and merges (the event listeners' catch-up may ask once more).
  reply = (cmd) => (cmd === 'kt_state' ? { available: false, reason: 'R', os: 'win32', arch: 'x64' } : cmd === 'kt_list' ? [] : null);
  const fresh = loadBridge({ os: 'linux', arch: 'x64' }).kurokawaTools;
  listeners = {}; tCalls = [];
  await fresh.ready(); await fresh.ready();
  assert.equal(tCalls.filter((c) => c.cmd === 'kt_state').length <= 2, true);
  assert.equal(fresh.os, 'win32'); assert.equal(fresh.reason, 'R');
  // Events: kt:tasks to every onTasks callback (after the asked list) until unsubscribed; listened to once.
  const seen = [];
  const off = fresh.onTasks((l) => seen.push(JSON.parse(JSON.stringify(l))));
  assert.equal(typeof off, 'function');
  fresh.onTasks(() => undefined);
  await new Promise((ok) => setTimeout(ok, 10));
  assert.equal((listeners['kt:tasks'] || []).length, 1, 'kt:tasks listened to once');
  assert.equal((listeners['kt:engineState'] || []).length, 1, 'kt:engineState listened to once');
  assert.equal((listeners['kt:files'] || []).length, 1, 'kt:files listened to once');
  // kt:files: each event to every onFilesJob callback, as it came, until unsubscribed.
  const jobs = []; const offJ = fresh.onFilesJob((e) => jobs.push(JSON.parse(JSON.stringify(e)))); fresh.onFilesJob(() => undefined);
  assert.equal((listeners['kt:files'] || []).length, 1, 'kt:files still listened to once');
  listeners['kt:files'][0]({ event: 'kt:files', payload: { id: 'fj-1', status: 'conflict', to: '/b/x', dir: false } });
  offJ(); listeners['kt:files'][0]({ event: 'kt:files', payload: { id: 'fj-1', status: 'done' } });
  assert.deepEqual(jobs, [{ id: 'fj-1', status: 'conflict', to: '/b/x', dir: false }]);
  assert.deepEqual(seen, [[]]);
  listeners['kt:tasks'][0]({ event: 'kt:tasks', payload: [{ id: 'g1', state: 'downloading' }] });
  assert.deepEqual(seen, [[], [{ id: 'g1', state: 'downloading' }]]);
  off();
  listeners['kt:tasks'][0]({ event: 'kt:tasks', payload: [] });
  assert.equal(seen.length, 2, 'unsubscribed');
  // kt:archiveProgress: to each onArchiveProgress callback until it is removed.
  const prog = []; const offP = fresh.onArchiveProgress((p) => prog.push(p)); await new Promise((ok) => setTimeout(ok, 5));
  listeners['kt:archiveProgress'][0]({ event: 'kt:archiveProgress', payload: { id: 'a1', done: 1, total: 2, file: 'x' } });
  offP(); assert.equal((listeners['kt:archiveProgress'] || []).length <= 1, true);
  assert.deepEqual(JSON.parse(JSON.stringify(prog)), [{ id: 'a1', done: 1, total: 2, file: 'x' }]);
  // kt:engineState: the state merged and the page told with the kt:engine-state DOM event, as the preload does.
  dispatched = [];
  listeners['kt:engineState'][0]({ event: 'kt:engineState', payload: { available: true, reason: '', os: 'win32', arch: 'x64' } });
  assert.equal(fresh.available, true); assert.equal(fresh.reason, '');
  assert.deepEqual(dispatched, ['kt:engine-state']);
  // retryEngine: the state it answers merged, and the page told.
  dispatched = []; reply = (cmd) => (cmd === 'kt_engine_retry' ? { available: false, reason: 'aria2c missing', os: 'win32', arch: 'x64' } : null);
  await fresh.retryEngine();
  assert.equal(fresh.available, false); assert.equal(fresh.reason, 'aria2c missing'); assert.deepEqual(dispatched, ['kt:engine-state']);
  // Without window.__TAURI__.event: the event plugin's own listen command, through __TAURI_INTERNALS__.
  const icalls = [];
  const iwin = { __TAURI_INTERNALS__: { invoke: (cmd, args) => { icalls.push({ cmd, args }); return Promise.resolve(cmd === 'kt_list' ? [] : 1); }, transformCallback: (f) => (typeof f === 'function' ? 7 : 0) } };
  vm.runInContext(readText(path.join(SRCROOT, 'desktop-tauri', 'bridge.js')), vm.createContext({ window: iwin, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array, JSON }));
  iwin.kurokawaTools.onTasks(() => undefined);
  await new Promise((ok) => setTimeout(ok, 10));
  const ls = icalls.filter((c) => c.cmd === 'plugin:event|listen').map((c) => c.args);
  assert.deepEqual(ls.map((a) => a.event).sort(), ['kt:engineState', 'kt:files', 'kt:tasks']);
  assert.ok(ls.every((a) => a.handler === 7 && a.target && a.target.kind === 'Any'));
  // No IPC at all: a clear rejection, not a TypeError at load.
  const bare = vm.createContext({ window: {}, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array });
  vm.runInContext(readText(path.join(SRCROOT, 'desktop-tauri', 'bridge.js')), bare);
  await assert.rejects(bare.window.kurokawaTools.list(), /IPC/);

  // Stage P6: what the system handed the app reaches the page as the preload's kt:open DOM event, once the page listens
  // for it (kt_open_take), and again on each kt:openPending; kt:hotkeyAdd / kt:openTask to their callbacks.
  {
    const got = []; let takes = 0; const evs = {}; const p6calls = [];
    const pwin = {
      __TAURI__: {
        core: { invoke: (cmd, args) => { p6calls.push({ cmd, args }); if (cmd === 'kt_open_take') { takes++; return Promise.resolve(takes === 1 ? ['magnet:?xt=urn:btih:abc', 'data:application/x-bittorrent;base64,ZDQ6'] : takes === 2 ? ['https://e.org/f.iso'] : []); } if (cmd === 'kt_task_take') return Promise.resolve(['cold1']); return Promise.resolve(cmd === 'kt_list' ? [] : null); } },
        event: { listen: (name, fn) => { (evs[name] = evs[name] || []).push(fn); return Promise.resolve(() => undefined); } },
      },
      dispatchEvent: (e) => { if (e.type === 'kt:open') got.push(e.detail); return true; },
      addEventListener: function () { return undefined; },
    };
    vm.runInContext(readText(path.join(SRCROOT, 'desktop-tauri', 'bridge.js')), vm.createContext({ window: pwin, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array, JSON, CustomEvent: FakeCustomEvent, setTimeout }));
    await new Promise((ok) => setTimeout(ok, 10));
    assert.equal(takes, 0, 'nothing taken before the page listens');
    pwin.addEventListener('kt:open', () => undefined); pwin.addEventListener('kt:open', () => undefined);
    await new Promise((ok) => setTimeout(ok, 10));
    assert.deepEqual(got, ['magnet:?xt=urn:btih:abc', 'data:application/x-bittorrent;base64,ZDQ6']);
    assert.equal((evs['kt:openPending'] || []).length, 1, 'kt:openPending listened to once');
    evs['kt:openPending'][0]({ event: 'kt:openPending', payload: {} }); await new Promise((ok) => setTimeout(ok, 10));
    assert.deepEqual(got.slice(2), ['https://e.org/f.iso']);
    assert.ok(pwin.__KT_OPEN_LOG__.length === 3 && pwin.__KT_OPEN_LOG__[0].startsWith('magnet:'));
    const hk = []; const oh = pwin.kurokawaTools.onHotkeyAdd((x) => hk.push(x)); const ot = []; pwin.kurokawaTools.onOpenTask((x) => ot.push(x)); await new Promise((ok) => setTimeout(ok, 5));
    evs['kt:hotkeyAdd'][0]({ payload: { mode: 'clip', text: 'magnet:?x' } }); evs['kt:openTask'][0]({ payload: 'g1' }); oh(); evs['kt:hotkeyAdd'][0]({ payload: { mode: 'clip', text: 'y' } });
    // (The original system: a click kept before the page listened — kt_task_take — handed to the callback first.)
    assert.deepEqual(JSON.parse(JSON.stringify(hk)), [{ mode: 'clip', text: 'magnet:?x' }]); assert.deepEqual(ot, ['cold1', 'g1']);
    assert.equal(p6calls.filter((c) => c.cmd === 'kt_task_take').length, 1, 'kt_task_take asked once per subscription');
    // (The app's notices — notices.rs: each call by its command, a press to the callback.)
    const N = pwin.kurokawaTools.notes, acts = []; const offN = N.onAct((x) => acts.push(x)); await N.show({ kind: 'chapters', notes: [] }); await N.gone(['chapters.a']); await N.gone('x'); await N.words({ rtl: true }); await N.take(); await new Promise((ok) => setTimeout(ok, 5));
    evs['kt:note'][0]({ payload: { id: 'chapters.a', act: 'read', at: 1 } }); offN(); assert.deepEqual(JSON.parse(JSON.stringify(acts)), [{ id: 'chapters.a', act: 'read', at: 1 }]);
    assert.deepEqual(JSON.parse(JSON.stringify(p6calls.filter((c) => c.cmd.startsWith('kt_note')))), [{ cmd: 'kt_note_show', args: { b: { kind: 'chapters', notes: [] } } }, { cmd: 'kt_note_gone', args: { ids: ['chapters.a'] } }, { cmd: 'kt_note_gone', args: { ids: [] } }, { cmd: 'kt_note_words', args: { o: { rtl: true } } }, { cmd: 'kt_note_take', args: {} }]);
  }

  // Device battery: kt:battery to onBattery's callback until it is removed.
  {
    // (PC mpv: kt:mpv to onMpv's callback until it is removed.)
    const gotM = []; const offM = fresh.onMpv((x) => gotM.push(x)); await new Promise((ok) => setTimeout(ok, 5));
    listeners['kt:mpv'][0]({ event: 'kt:mpv', payload: { prop: 'time-pos', value: 12.5 } }); offM();
    for (const f of listeners['kt:mpv'] || []) f({ event: 'kt:mpv', payload: { event: 'end' } });
    assert.deepEqual(JSON.parse(JSON.stringify(gotM)), [{ prop: 'time-pos', value: 12.5 }]);
    assert.equal((listeners['kt:mpv'] || []).length, 0, 'kt:mpv unlistened');
    const got = []; const offB = fresh.onBattery((x) => got.push(x)); await new Promise((ok) => setTimeout(ok, 5));
    listeners['kt:battery'][0]({ event: 'kt:battery', payload: { now: 5, devices: [{ key: 'bt:{A}' }] } }); offB();
    for (const f of listeners['kt:battery'] || []) f({ event: 'kt:battery', payload: { now: 6, devices: [] } });
    assert.deepEqual(JSON.parse(JSON.stringify(got)), [{ now: 5, devices: [{ key: 'bt:{A}' }] }]);
    assert.equal((listeners['kt:battery'] || []).length, 0, 'unlistened');
    // (Piece 3: kt:bt to onBt's callback until it is removed.)
    const gotBt = []; const offBt = fresh.onBt((x) => gotBt.push(x)); await new Promise((ok) => setTimeout(ok, 5));
    listeners['kt:bt'][0]({ event: 'kt:bt', payload: { available: true, radio: 'on', devices: [] } }); offBt();
    for (const f of listeners['kt:bt'] || []) f({ event: 'kt:bt', payload: { radio: 'off' } });
    assert.deepEqual(JSON.parse(JSON.stringify(gotBt)), [{ available: true, radio: 'on', devices: [] }]);
    assert.equal((listeners['kt:bt'] || []).length, 0, 'kt:bt unlistened');
  }

  // Screen translator: a region of null (the whole picture) sent as null, as the preload sends it; kt:screenCaption to
  // onScreenCaption's callback until it is removed.
  {
    tCalls = []; eCalls = [];
    await pre.screenRegion(null); await kt.screenRegion(null);
    assert.deepEqual(JSON.parse(JSON.stringify(tCalls.filter((c) => c.cmd === 'kt_screen_region').map((c) => c.args))), [{ r: null }]);
    assert.deepEqual(eCalls[0].a, [null]);
    const caps = []; const offC = fresh.onScreenCaption((x) => caps.push(x)); await new Promise((ok) => setTimeout(ok, 5));
    listeners['kt:screenCaption'][0]({ event: 'kt:screenCaption', payload: { text: 'Hello' } }); offC();
    for (const f of listeners['kt:screenCaption'] || []) f({ event: 'kt:screenCaption', payload: { text: 'gone' } });
    assert.deepEqual(JSON.parse(JSON.stringify(caps)), [{ text: 'Hello' }]);
    assert.equal((listeners['kt:screenCaption'] || []).length, 0, 'unlistened');
  }

  // Stage P7: the browser's script in the Rust shell is native/grab.js, unchanged (the Electron copy it once matched is gone).
  {
    const g = await import(require('node:url').pathToFileURL(path.join(SRCROOT, 'native', 'embed-grab.mjs')).href);
    // (Line ends compared as LF: a Windows checkout gives grab.js CRLF — CI run 43543617161's Windows job failed here.)
    const lf = (t) => t.replace(/\r\n/g, '\n').trim();
    assert.equal(lf(readText(path.join(SRCROOT, 'desktop-tauri', 'src-tauri', 'src', 'grab.js'))), lf(g.grabSource()), 'grab.js ≠ native/grab.js');
  }

  // Screen translator: the OCR helpers' scripts the Tauri shell writes are screentr.cjs's, unchanged (line ends as LF).
  {
    const cjs = readText(path.join(SRCROOT, 'desktop', 'screentr.cjs'));
    const lf = (t) => t.replace(/\r\n/g, '\n');
    for (const name of ['kt-ocr.ps1', 'kt-ocr.js']) {
      const at = cjs.indexOf(`script('${name}', \``); assert.ok(at > 0, `${name} in screentr.cjs`);
      let i = at + `script('${name}', \``.length; let body = '';
      for (;;) { const c = cjs[i]; if (c === '\\') { body += cjs[i + 1]; i += 2; continue; } if (c === '`') break; body += c; i++; }
      assert.equal(lf(readText(path.join(SRCROOT, 'desktop-tauri', 'src-tauri', 'src', name))), lf(body), `src-tauri/src/${name} ≠ screentr.cjs's`);
    }
  }

  // Rust: every command the bridge calls is registered, with the argument names the bridge sends.
  const src = path.join(SRCROOT, 'desktop-tauri', 'src-tauri', 'src');
  const main = readText(path.join(src, 'main.rs'));
  const handler = main.slice(main.indexOf('generate_handler!['), main.indexOf(']', main.indexOf('generate_handler![')));
  const registered = [...handler.matchAll(/\b\w+::(kt_\w+)/g)].map((m) => m[1]);
  const params = {};
  for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.rs'))) {
    const code = readText(path.join(src, f));
    for (const m of code.matchAll(/#\[tauri::command\]\s*pub async fn (kt_\w+)\(([^)]*)\)/g)) {
      assert.ok(!(m[1] in params), `${m[1]} defined twice`);
      params[m[1]] = m[2].split(',').map((x) => x.trim()).filter(Boolean).filter((x) => !/:\s*(AppHandle|tauri::Window)$/.test(x)).map((x) => x.split(':')[0].trim());
    }
  }
  assert.deepEqual([...registered].sort(), Object.keys(params).sort(), 'main.rs registers ≠ the commands src-tauri/src defines');
  sent.kt_state = []; sent.kt_list = sent.kt_list || [];
  for (const [cmd, ks] of Object.entries(sent)) {
    assert.ok(registered.includes(cmd), `${cmd} not registered in main.rs`);
    assert.deepEqual([...ks].sort(), [...params[cmd]].sort(), `${cmd}: bridge sends ${ks}, Rust takes ${params[cmd]}`);
  }
  // (Tools 0.21 P11 review: an archive with the engine's journal v2 beside it is never handed to the shared crate's first-design code: list,
  // restore and extract each ask the journal's version first — the shared crate would read the saved tail as a directory, or drop the journal.)
  { const ar = readText(path.join(src, 'archives.rs')); const body = (name) => { const i = ar.indexOf(`pub async fn ${name}(`); return ar.slice(i, ar.indexOf('\n}\n', i)); };
    for (const [cmd, old] of [['kt_archive_list', 'archive::list('], ['kt_archive_restore', 'archive::restore('], ['kt_archive_extract', 'archive::extract(']]) {
      const b = body(cmd); const v2 = cmd === 'kt_archive_extract' ? b.indexOf('crate::extractcmds::extract(') : b.indexOf('journal_version('); assert.ok(v2 > 0 && v2 < b.indexOf(old), `${cmd}: the journal's version asked before ${old}`); }
    const ex = readText(path.join(src, 'extractcmds.rs')); const fx = ex.slice(ex.indexOf('pub fn extract('), ex.indexOf('pub fn list_v2('));
    assert.ok(fx.indexOf('journal_version(') > 0 && fx.indexOf('journal_version(') < fx.indexOf('archive::format_of('), 'extract: a v2 journal finished by the engine before anything else');
    // (Round four: finished without asking only when this app's registry points at the journal — or the page's sheet confirmed; restore and listing
    // only for the in-place job of that very archive; a finished job's journal beside a new archive: the archive listed and extracted as itself.)
    assert.ok(/ej::finish_beside\(path, reg\.as_deref\(\), flag\(o, "finishBeside"\)/.test(fx) && /let reg = registry\(app\);/.test(fx), 'extract: finish_beside with this app\'s registry and the page\'s confirmation');
    const fn = (name) => ex.slice(ex.indexOf(`pub fn ${name}(`), ex.indexOf('\n}\n', ex.indexOf(`pub fn ${name}(`)));
    assert.ok(fn('restore_v2').includes('ej::restore_beside(') && !fn('restore_v2').includes('ej::restore('), 'restore_v2: only the job of that very archive');
    assert.ok(fn('list_v2').includes('ej::left_beside(') && !fn('list_v2').includes('ej::left_entries('), 'list_v2: only the job of that very archive');
    assert.ok(body('kt_archive_list').includes('archive::list_fresh(') && body('kt_archive_extract').includes('archive::extract_fresh(') && body('kt_archive_extract').includes('archive::list_fresh('), 'a finished job\'s journal beside a new archive: listed and extracted as itself');
    // (Round five: «Forget this job» for a blocked one goes to the engine's forget_blocked with this app's registry — not the {} that did nothing.)
    { const i = ex.indexOf('pub async fn kt_archive_job('); const kj = ex.slice(i, ex.indexOf('\n}\n', i)); assert.ok(/"forget" => ej::forget_blocked\(jp, reg\.as_deref\(\), &DISK\)/.test(kj) && /let reg = registry\(&app\);/.test(kj), 'kt_archive_job: forget'); } }
  // (0.21 P8 round 4) The outside players' relay asks for its sources through the shell's no-redirect client — the
  // user's DNS-over-HTTPS choice and the app's cookie jar — never a bare reqwest client of its own; that client is
  // built as client() is (same builder, DoH resolver on its DoH slot) and client() itself still follows redirects.
  {
    const ext = readText(path.join(src, 'extplayer.rs'));
    const rc = ext.slice(ext.indexOf('fn relay_client()'), ext.indexOf('\n}\n', ext.indexOf('fn relay_client()')));
    assert.ok(/kurokawa_shell::net::client_no_redirect\(\)/.test(rc), 'relay_client uses net::client_no_redirect()');
    assert.ok(!/Client::builder\(\)|ClientBuilder|Policy::/.test(ext), 'extplayer.rs builds no reqwest client of its own');
    for (const f of fs.readdirSync(src).filter((x) => x.endsWith('.rs'))) {
      if (/streamproxy|extplayer|streamserver/.test(f)) assert.ok(!/reqwest::Client::builder\(\)/.test(readText(path.join(src, f))), `${f}: no bare reqwest client`);
    }
    const net = readText(path.join(ROOT, '..', '..', 'shared', 'shell-rs', 'src', 'net.rs'));
    const fnBody = (name) => { const a = net.indexOf(`fn ${name}(`); assert.ok(a > 0, `net.rs: ${name}`); return net.slice(a, net.indexOf('\n}\n', a)); };
    assert.ok(/client_slot\(doh_active\(\), true\)/.test(fnBody('client')), 'client(): DoH as chosen, redirects followed');
    assert.ok(/doh_server\(\)\.is_some\(\) \|\| doh_hook\(\)\.is_some\(\)/.test(fnBody('doh_active')), 'doh_active: the chain hook or the one resolver');
    assert.ok(/client_slot\(doh_active\(\), false\)/.test(fnBody('client_no_redirect')), 'client_no_redirect(): DoH as chosen, no redirects');
    const sc = fnBody('slot_client');
    assert.ok(/builder\(follow\)/.test(sc) && /slot_uses_doh\(slot\)/.test(sc) && /dns_resolver\(Arc::new\(DohResolver\)\)/.test(sc), 'slot_client: one builder, DoH resolver on the DoH slots');
    const b = fnBody('builder'), bb = fnBody('bare_builder');
    assert.ok(/bare_builder\(follow_redirects\)\.cookie_provider\(jar\(\)\)/.test(b) && /Policy::limited\(20\)/.test(bb) && /Policy::none\(\)/.test(bb), 'builder: the shared jar, 20 redirects or none');
    // The plugins' client: no redirects and no cookie jar (bare_builder), the same DoH choice.
    const iso = fnBody('client_isolated_no_redirect');
    assert.ok(/bare_builder\(false\)/.test(iso) && !/jar\(\)|cookie_provider|builder\(true\)/.test(iso) && /doh_active\(\)/.test(iso) && /dns_resolver\(Arc::new\(DohResolver\)\)/.test(iso), 'client_isolated_no_redirect(): no jar, no redirects, DoH as chosen');
    for (const s of ['PLAIN', 'VIA_DOH', 'PLAIN_NR', 'VIA_DOH_NR']) assert.ok(new RegExp(`static ${s}: OnceLock<reqwest::Client>`).test(net), `net.rs caches ${s}`);
  }
  // The self-test script: inert without its settings; its verdict; a full run against a fake bridge passes, and fails
  // when one answer is wrong.
  const stSrc = readText(path.join(SRCROOT, 'desktop-tauri', 'selftest.js'));
  const sw = { addEventListener() { throw new Error('should be inert'); } };
  vm.runInContext(stSrc, vm.createContext({ window: sw, Promise, Object, Array, String, Error, JSON, Uint8Array, Date, setTimeout, clearTimeout }));
  const lib = sw.__KT_SELFTEST_LIB__;
  assert.ok(lib && typeof lib.run === 'function', 'selftest.js exposes its lib');
  assert.equal(sw.__KT_SELFTEST_STARTED__, undefined);
  assert.equal(lib.verdict([]), 1);
  assert.equal(lib.verdict([{ ok: true }, { ok: false, required: false }]), 0);
  assert.equal(lib.verdict([{ ok: true }, { ok: false }]), 1);
  assert.equal(lib.join('C:\\T\\', 'a', 'win32'), 'C:\\T\\a');
  assert.equal(lib.join('/tmp/', 'a', 'linux'), '/tmp/a');
  assert.ok(lib.sameBytes(new Uint8Array([1, 2]).buffer, [1, 2]) && !lib.sameBytes([1], [1, 2]));
  const crypto = require('node:crypto');
  const megaPlain = Buffer.from('mega ✓ '.repeat(20)); const megaEnc = Buffer.from(megaPlain.map((b) => b ^ 0x5a));
  assert.deepEqual(JSON.parse(JSON.stringify(lib.b64bytes(megaPlain.toString('base64')))), [...megaPlain]);
  const cfg = { otherTemp: '/other', megaKey: 'k', megaPlainB64: megaPlain.toString('base64'), megaEncB64: megaEnc.toString('base64'), base: 'http://127.0.0.1:1', temp: '/tmp', aria2Bin: '/r/aria2/linux-x64/aria2c', aria2Bundled: true, wantBundled: true, text: 'T ✓', gzText: 'G', binB64: Buffer.from([...Array(256).keys()]).toString('base64'), bigSize: 2097152, bigSha256: 'ab', os: 'linux', dohHost: 'kr-doh-selftest.test', largeSize: 3145728 };
  for (const k of ['md5', 'sha1', 'sha256']) assert.equal(lib.ABC[k], crypto.createHash(k).update('abc').digest('hex'), `known ${k} of abc`);
  // (A pretend disk for the P3 checks: files by path, folders implied by them; the jobs with the phone's rules, enough
  // for the script's checks — questions, apply-to-all, skip, into itself, pace + cancel, moves, deletes.)
  function fakeDisk() {
    const files = new Map(); const fileSubs = []; const jobs = {}; const early = new Set(); const zips = new Map(); const arcSubs = []; const fontLists = {};
    // (A stored zip's names, from its central directory.)
    const zipNames = (raw) => { const b = Buffer.from(raw, 'latin1'); const e = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); if (e < 0) return []; const out = []; let p = b.readUInt32LE(e + 16); for (let k = 0; k < b.readUInt16LE(e + 10); k++) { const nl = b.readUInt16LE(p + 28); out.push(b.subarray(p + 46, p + 46 + nl).toString('utf8')); p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32); } return out; };
    const under = (d) => [...files.keys()].filter((k) => k.startsWith(d + '/'));
    const isDir = (p) => under(p).length > 0;
    const base = (p) => p.split('/').pop();
    const emit = (e) => setTimeout(() => fileSubs.slice().forEach((f) => f(JSON.parse(JSON.stringify(e)))), 1);
    const keepBoth = (to) => { const m = /^(.*?)(\.[^./]*)?$/.exec(to); for (let i = 2; ; i++) { const c = `${m[1]} (${i})${m[2] || ''}`; if (!files.has(c) && !isDir(c)) return c; } };
    const run = async (o) => {
      const j = (jobs[o.id] = { cancel: early.delete(o.id), standing: o.conflict || 'ask', answer: null, wake: null }); const end = { id: o.id, failed: [], skipped: 0, files: 0 }; const remaining = []; let left = 0;
      const ask = (from, to) => new Promise((ok) => { if (j.standing !== 'ask') return ok(j.standing); j.wake = ok; emit({ id: o.id, status: 'conflict', from, to, size: (files.get(from) || '').length, existingSize: (files.get(to) || '').length, dir: false }); });
      for (const p of o.paths) {
        if (j.cancel) { if (o.op === 'move') { left++; remaining.push(p); } continue; }
        if (o.op === 'delete') { for (const k of [p, ...under(p)]) if (files.delete(k)) end.files++; continue; }
        if (isDir(p) && (o.dest + '/').startsWith(p + '/')) { end.failed.push(base(p) + ': into itself'); continue; }
        const list = isDir(p) ? under(p).map((k) => [k, o.dest + '/' + base(p) + k.slice(p.length)]) : [[p, o.dest + '/' + base(p)]];
        for (const [from, to0] of list) {
          let to = to0;
          if (o.pace) { emit({ id: o.id, status: 'progress', done: 1, total: 2, files: 0, ofFiles: 1, name: base(from) }); await new Promise((ok) => setTimeout(ok, 30)); if (j.cancel) { if (o.op === 'move') { left++; remaining.push(p); } break; } }
          if (files.has(to)) { const a = await ask(from, to); if (a === 'skip') { end.skipped++; if (o.op === 'move') { left++; remaining.push(p); } continue; } if (a === 'keep') to = keepBoth(to); }
          files.set(to, files.get(from)); end.files++; if (o.op === 'move') files.delete(from);
        }
      }
      delete jobs[o.id]; emit({ ...end, status: j.cancel ? 'cancelled' : 'done', ...(o.op === 'move' ? { left, remaining } : {}) });
    };
    return {
      files,
      has: (p) => files.has(p) || isDir(p),
      writeText: async (o) => { files.set(o.path, o.text); return { ok: true }; },
      deletePath: async (p) => { for (const k of [p, ...under(p)]) files.delete(k); return { ok: true, trashed: true }; },
      archiveFree: async () => ({ free: 5e9 }), fontDirs: async () => ['/usr/share/fonts'], fontIndex: async () => [{ path: '/usr/share/fonts/a.ttf', size: 9, mtime: 1, families: ['A'] }],
      megaDecrypt: async (o) => { const b = files.get(o.path); files.set(o.path, Buffer.from(b, 'latin1').map((x) => x ^ 0x5a).toString('latin1')); return true; },
      filesJob: async (o) => { void run(o); return { id: o.id }; },
      filesCancel: async (o) => { const j = jobs[o.id]; if (j) { j.cancel = true; if (j.wake) j.wake('skip'); } else early.add(o.id); },
      homeDir: async () => '/home/u',
      filesRoots: async () => ({ allFiles: true, roots: [{ kind: 'home', path: '/home/u', name: 'u', readable: true }, { kind: 'drive', path: '/', name: '/', readable: true, free: 5e9, total: 9e9 }] }),
      filesStat: async (o) => { const d = isDir(o.path); const f = files.has(o.path); const p = o.path; return { exists: d || f, name: base(p), path: p, dir: d, size: f ? files.get(p).length : 0, mtime: d || f ? 1 : 0, readable: d || f, writable: d || f, hidden: false }; },
      filesMkdir: async (o) => { files.set(o.path + '/.dir', ''); return { ok: true, path: o.path }; },
      filesRename: async (o) => { if (/[\\/]/.test(o.name)) throw new Error('bad name'); const to = o.path.replace(/[^/]*$/, o.name); if (files.has(to) || isDir(to)) throw new Error('exists'); for (const k of [o.path, ...under(o.path)]) { const v = files.get(k); files.delete(k); files.set(to + k.slice(o.path.length), v); } return { ok: true, path: to }; },
      filesAnswer: async (o) => { const j = jobs[o.id]; if (!j) return; if (/All$/.test(o.answer)) j.standing = o.answer.replace(/All$/, ''); const w = j.wake; j.wake = null; if (w) w(o.answer.replace('All', '')); },
      onFilesJob: (cb) => { fileSubs.push(cb); return () => { const i = fileSubs.indexOf(cb); if (i >= 0) fileSubs.splice(i, 1); }; },
      // (Archives, stage P7: a zip made here is its entries kept by path; one written as bytes — the hostile one — is
      // read for its names; extracting writes the entries chosen, refuses a name that leaves the folder.)
      __write: (o) => { files.set(o.p, Buffer.from(o.b64, 'base64').toString('latin1')); return true; },
      archiveCreate: async (o) => { const ents = []; for (const inp of o.inputs) { const b = base(inp); if (files.has(inp)) ents.push([b, files.get(inp)]); for (const k of under(inp).sort()) ents.push([b + k.slice(inp.length), files.get(k)]); } zips.set(o.out, ents); files.set(o.out, 'PK'); arcSubs.forEach((f) => f({ id: o.id, done: 1, total: 1, file: '' })); return { files: ents.length, path: o.out, size: 2 }; },
      archiveList: async (o) => { const z = zips.get(o.path) || zipNames(files.get(o.path) || '').map((n) => [n, '']); const evil = z.map((e) => e[0]).find((n) => n.startsWith('../')); return { format: 'zip', entries: z.map(([p, d]) => ({ path: p, size: Buffer.from(d, 'latin1').length, dir: false, mtime: Date.now() })), total: 0, encrypted: false, inPlaceOk: true, resumable: false, largest: 0, free: 5e9, ...(evil ? { unsafe: evil } : {}) }; },
      archiveExtract: async (o) => { const z = zips.get(o.path) || zipNames(files.get(o.path) || '').map((n) => [n, '']); const evil = z.map((e) => e[0]).find((n) => n.startsWith('../')); if (evil) throw new Error('unsafePath ' + evil); const want = (n) => !o.only || o.only.some((w) => n === w || (w.endsWith('/') && n.startsWith(w))); let n = 0; for (const [p, d] of z) if (want(p)) { files.set(o.dest + '/' + p, d); n++; } if (o.inPlace) { files.delete(o.path); zips.delete(o.path); } return { files: n, dest: o.dest }; },
      archiveTest: async (o) => ({ ok: true, files: (zips.get(o.path) || []).length, bad: [] }),
      // (FONTNET-E: install for this account, the TEMP variant — the same bytes skipped, the app's own list removed.)
      fontInstall: async (o) => { if (!o.test) throw new Error('windowsOnly'); const d = o.test + '/Fonts'; const mine = fontLists[o.test] = fontLists[o.test] || []; return { state: 'ok', files: o.files.map((f) => { const there = [...files.keys()].find((k) => k.startsWith(d + '/') && files.get(k) === f.b64); if (there) return { name: f.name, result: 'alreadyThere', path: there, reason: '' }; const p = d + '/' + f.name; files.set(p, f.b64); mine.push(p); return { name: f.name, result: 'installed', path: p, reason: '' }; }) }; },
      fontInstalled: async (o) => ({ state: 'ok', fonts: (fontLists[o.test] || []).filter((p) => files.has(p)).map((p) => ({ path: p })) }),
      fontUninstall: async (o) => { const mine = fontLists[o.test] || []; const out = mine.map((p) => { files.delete(p); return { name: base(p), result: 'removed', path: p, reason: '' }; }); fontLists[o.test] = []; return { state: 'ok', files: out }; },
      archiveExisting: async (o) => ({ existing: o.names.filter((n) => !n.startsWith('..') && files.has(o.dest + '/' + n)) }),
      onArchiveProgress: (cb) => { arcSubs.push(cb); return () => { const i = arcSubs.indexOf(cb); if (i >= 0) arcSubs.splice(i, 1); }; },
    };
  }
  function fakeKt(bad) {
    let subs = []; let task = null; const disk = fakeDisk(); let doh = 'off'; let dnsCount = 0; let icon = null;
    // (keepRunning: true until the page says — as the Windows shell starts, DL1-C; the icon shown while it or tray is on.)
    const desk = { prefs: { keepAwake: true, whenDone: 'nothing', notifyDone: true, tray: false, keepRunning: true, hotkeys: {} }, bound: [], mini: false, hk: [], openLog: [] };
    const p6 = {
      __desk: desk,
      desktopPrefs: async (o) => { const P = desk.prefs; if ('keepAwake' in o) P.keepAwake = !!o.keepAwake; if (['nothing', 'quit', 'sleep', 'shutdown'].includes(o.whenDone)) P.whenDone = o.whenDone; if ('notifyDone' in o) P.notifyDone = !!o.notifyDone; if ('tray' in o) P.tray = !!o.tray; if ('keepRunning' in o) P.keepRunning = !!o.keepRunning;
        const r = { ...P }; if (o.hotkeys) { P.hotkeys = o.hotkeys; desk.bound = []; const err = {}; for (const [m, a] of Object.entries(o.hotkeys)) { if (/AltGr/.test(a)) err[m] = 'key'; else desk.bound.push([a, m]); } if (Object.keys(err).length) r.hotkeyErrors = err; } r.hotkeys = P.hotkeys; return r; },
      mini: async (o) => { if (o.action === 'open') desk.mini = true; if (o.action === 'close') desk.mini = false; return { open: desk.mini }; },
      onHotkeyAdd: (cb) => { desk.hk.push(cb); return () => { desk.hk = desk.hk.filter((f) => f !== cb); }; },
      // (Stage P7: the pretend browser — its window, what it hands the app.)
      browse: async (o) => { desk.br = { url: o.url }; return true; }, onBrowser: (cb) => { desk.brSubs = [cb]; return () => { desk.brSubs = []; }; },
      captureUrl: (o) => new Promise((ok) => { desk.capture = { o, ok }; }), siteWindow: async (o) => /^https:\/\//.test(o.url),
      // (FONTNET-G: the pretend font window — sent only to a host on its list; the self-test's font «downloaded» into its folder.)
      fontWindow: (o) => new Promise((ok) => { desk.fw = desk.fw || {}; desk.fw[o.id] = { o, ok, open: true, files: [] }; }),
      fontWindowFiles: async (o) => { const w = (desk.fw || {})[o.id]; return { open: !!(w && w.open), files: w ? w.files.slice() : [] }; },
      fontWindowGo: async (o) => { const w = (desk.fw || {})[o.id]; let h = ''; try { h = new URL(o.url).host; } catch (e) { return false; } if (!w || !w.open || !w.o.hosts.includes(h)) return false;
        if (/\/site\/font\.ttf$/.test(o.url)) { const b = '\x00\x01\x00\x00' + '\x00'.repeat(8) + ' kurokawa selftest font'; const p = `/tmp/fontwin/${o.id}/1-kt-selftest-font.ttf`; disk.files.set(p, b); w.files.push({ path: p, name: 'kt-selftest-font.ttf', bytes: b.length }); } return true; },
      fontWindowClear: async (o) => { for (const k of [...disk.files.keys()]) if (k.startsWith(`/tmp/fontwin/${o.id}/`)) disk.files.delete(k); if (desk.fw) delete desk.fw[o.id]; return true; },
      // (PC mpv: the CI runner's case — no libmpv-2.dll; the real methods' objects.)
      mpvAvailable: async () => ({ available: false, reason: 'libmpv-2.dll not found' }), mpvOpen: async (o) => { if (!o || typeof o.url !== 'string' || typeof o.options !== 'object') throw new Error('bad open'); throw new Error('libmpv-2.dll not found'); },
      mpvGet: async (o) => ({ value: o && typeof o.name === 'string' ? null : 'bad' }), mpvClose: async () => undefined,
    };
    const push = () => subs.forEach((f) => f(task ? [JSON.parse(JSON.stringify(task))] : []));
    const later = (f) => setTimeout(f, 5);
    return {
      platform: 'desktop', available: false, reason: '', os: 'linux',
      ready: async () => ({ os: 'linux', arch: 'x64', available: false }), async retryEngine() { this.available = true; },
      roots: async () => ({ roots: ['/d'] }), defaultDir: async () => '/d/Kurokawa', listDir: async () => ({ exists: true, entries: [] }),
      writeTemp: async () => '/tmp/kt-selftest.txt', pathInfo: async () => ({ exists: true, dir: false, size: 3 }),
      readFile: async (p) => (disk.files.has(p) ? new Uint8Array(Buffer.from(disk.files.get(p), 'latin1')).buffer : p.endsWith('.txt') ? new Uint8Array([97, 98, 99]).buffer : new Uint8Array([0, 1, 2, 255]).buffer),
      writeTempBytes: async (o) => { if (/mega/.test(o.name)) { disk.files.set('/tmp/kt-selftest/' + o.name, Buffer.from(o.b64, 'base64').toString('latin1')); return '/tmp/kt-selftest/' + o.name; } return '/tmp/kt-selftest/kt-selftest.bin'; },
      ...Object.fromEntries(['writeText', 'deletePath', 'archiveFree', 'fontDirs', 'fontIndex', 'megaDecrypt', 'filesJob', 'filesCancel', 'filesAnswer', 'onFilesJob', 'homeDir', 'filesRoots', 'filesStat', 'filesMkdir', 'filesRename', 'fontInstall', 'fontInstalled', 'fontUninstall', '__write', 'archiveCreate', 'archiveList', 'archiveExtract', 'archiveTest', 'archiveExisting', 'onArchiveProgress'].map((k) => [k, disk[k]])),
      hashFile: async (p) => (p.endsWith('.txt') ? { ...lib.ABC, size: 3 } : { sha256: cfg.bigSha256, size: cfg.bigSize }),
      removeFile: async (p) => { disk.files.delete(p); }, exists: async (ps) => ps.map((p) => disk.has(p) || p.includes('renamed')),
      // (Stage P8: the pretend resolver — the made-up name found while it is chosen —, the probe, the updater.)
      setDoh: async (o) => { doh = o.provider; dnsCount++; return { provider: o.provider }; },
      dohProbe: async () => ({ ok: false, ms: 3, why: 'no such name' }),
      installUpdate: async () => { throw new Error('kt-update:bare'); }, updateDownload: async () => 'unsupported', updateInstall: async () => false,
      onUpdateProgress: () => () => undefined, __icon: () => icon,
      appIcon: async (o) => { if (!o || !('set' in o)) return icon; if (o.set && !/^data:image\/png;base64,iVBOR/.test(o.set)) throw new Error('not a PNG'); icon = o.set || null; return true; },
      http: async (o) => {
        if (o.url.includes(cfg.dohHost)) { if (doh === 'off') throw new Error('dns error'); return { status: 200, url: o.url, headers: {}, body: cfg.text }; }
        if (o.url.endsWith('/dns-count')) return { status: 200, url: o.url, headers: {}, body: String(dnsCount) };
        const u = o.url.slice(cfg.base.length);
        if (u === '/text' || u === '/redirect') return { status: 200, url: cfg.base + '/text', headers: { 'x-kt-test': '1', 'x-kt-multi': bad ? 'a' : 'a, b' }, body: cfg.text };
        if (u === '/gzip') return { status: 200, url: o.url, headers: {}, body: cfg.gzText };
        if (u === '/bin') return { status: 200, url: o.url, headers: {}, body: cfg.binB64 };
        if (u === '/echo') return { status: 200, url: o.url, headers: {}, body: String(o.method).toUpperCase() + ':' + o.body };
        return { status: 404, url: o.url, headers: {}, body: '' };
      },
      clipboardText: async () => '',
      onTasks(cb) { subs.push(cb); cb([]); return () => { subs = subs.filter((f) => f !== cb); }; },
      setLimits: async () => undefined,
      add: async (o) => { task = { id: 'g1', kind: 'http', engine: 'native', state: 'downloading', done: 100, total: cfg.bigSize, name: o.name, dir: o.dir, files: [{ path: o.name }], source: o.source, addedAt: 1 }; later(push); setTimeout(push, 10); return { ...task }; },
      pause: async () => { task.state = 'paused'; later(push); },
      resume: async () => { Object.assign(task, { state: 'done', done: cfg.bigSize, doneAt: 2 }); later(push); },
      rename: async (o) => { task.name = o.name; task.files[0].path = o.name; return o.name; },
      list: async () => (task ? [JSON.parse(JSON.stringify(task))] : []),
      remove: async () => { task = null; },
      // (Stage P6: desktop.rs as its rules say — an AltGr hotkey refused, the rest bound; the mini window; hotkey presses.)
      ...p6,
    };
  }
  const doc = { querySelector: () => ({ className: 'nav-rail' }), querySelectorAll: () => [1, 2, 3] };
  // (Also the two halves CI launches since P5 merged — cfg.part 1 and 2 (KT_SELFTEST_PART): each passes, and together
  // they hold every check of the whole run.)
  const byPart = {};
  for (const [bad, part, flaky] of [[false, 0], [true, 0], [false, 1], [false, 2], [false, 0, true]]) {
    const sent2 = [];
    const kt2 = fakeKt(bad);
    // (Screen translator: a pretend screen — tests/screenfake.cjs.)
    const SCR = require('./screenfake.cjs')(cfg, flaky ? { flaky: true } : undefined); Object.assign(kt2, SCR.kt);
    const D = kt2.__desk;
    const siteAct = (o) => (o.act === 'list' ? (D.capture ? [{ label: 'kt-site-capture-1', url: D.capture.o.url }] : []) : o.act === 'go' ? (D.capture && D.capture.o.marker && o.url.includes(D.capture.o.marker) ? (D.capture.ok(o.url), D.capture = null, true) : true) : o.act === 'close' ? (D.capture && (D.capture.ok(null), D.capture = null), true) : undefined);
    const brTell = (o) => setTimeout(() => (D.brSubs || []).forEach((f) => f(o)), 5);
    // (Two tabs once the test's page is open: a browser that was used before puts back what was left open — browser.rs restore.)
    const brGuard = { ask: null, dropped: 0, tabs: 2 };
    const brAct = (o) => (o.act === 'list' ? (D.br ? [{ label: 'ktb-keep-1', visible: false, url: 'about:blank' }, { label: 'ktb-browse-2', active: true, visible: true, url: D.br.url }] : [])
      : o.act === 'state' ? { tabs: Array(brGuard.tabs).fill({}), ask: brGuard.ask, dropped: brGuard.dropped, back: D.br.url !== 'about:blank' && brGuard.at > 0, fwd: brGuard.at === 0, start: D.br.url === 'about:blank' }
      : o.act === 'cmd' && /^(go|back|forward|new|reopen)$/.test(o.cmd.act) ? (brGuard.at = o.cmd.act === 'back' ? 0 : 1, brGuard.tabs += o.cmd.act === 'new' || o.cmd.act === 'reopen' ? 1 : 0, D.br.url = o.cmd.act === 'new' ? 'about:blank' : o.cmd.act === 'back' ? cfg.base + '/site/' : cfg.base + '/site/popup', true)
      : o.act === 'cmd' && o.cmd.act === 'answer' ? (brGuard.ask = null, true) : o.act === 'cmd' && o.cmd.act === 'tab' ? (brGuard.tabs++, D.br.url = o.cmd.url, true) : o.act === 'cmd' && o.cmd.act === 'close' ? (brGuard.tabs--, D.br.url = cfg.base + '/site/', true)
      : o.act === 'cmd' ? (brTell({ kind: 'links', url: D.br.url, title: 'KR site', links: [{ href: cfg.base + '/site/file.epub', text: 'f', kind: 'a' }], ua: 'UA' }), true)
      : o.act === 'eval' ? (/magnet:/.test(o.js) ? brTell({ kind: 'download', url: JSON.parse(o.js.slice(16, -1)) }) : /"dl"/.test(o.js) ? brTell({ kind: 'download', url: cfg.base + '/site/file.epub', name: 'f.epub', referer: D.br.url, cookie: 'kr_site=1' }) : /"pop"/.test(o.js) ? brGuard.dropped++ : /location\.href/.test(o.js) ? (brGuard.ask = JSON.parse(o.js.slice(16, -1))) : 0, true)
      : o.act === 'cookies' ? { cookie: 'kr_site=1', api: true, download: true } : o.act === 'close' ? (D.br = null, true) : undefined);
    const trayShown = () => !!(D.prefs.tray || D.prefs.keepRunning);
    const deskAct = (o) => (o.act === 'closeAct' ? (D.prefs.keepRunning && trayShown() ? 'hide' : (o.moving || 0) > 0 ? 'ask' : 'quit') : o.act === 'state' ? { trayPossible: true, tray: trayShown(), keepRunning: D.prefs.keepRunning, shortcuts: true, single: true, progressApi: true, os: 'linux', bound: D.bound } : o.act === 'hotkey' ? (D.hk.forEach((f) => f({ mode: o.mode, text: '' })), true)
      : o.act === 'progress' ? true : o.act === 'awake' ? { awake: !!o.on, alive: !!o.on, how: 'systemd-inhibit' } : o.act === 'notify' ? true : o.act === 'windows' ? [{ label: 'main', visible: true, decorated: false }, ...(D.mini ? [{ label: 'mini', visible: true, decorated: false }] : [])]
      : o.act === 'second' ? (D.openLog.push(o.args[0], 'data:application/x-bittorrent;base64,ZDQ6aW5mb2Rl'), { ended: true, code: 0 }) : undefined);
    const env = { openLog: () => D.openLog, sleep: () => new Promise((ok) => setTimeout(ok, 2)), invoke: (cmd, args) => { sent2.push({ cmd, args }); if (cmd === 'kt_selftest_desk') return Promise.resolve(deskAct(args.o)); if (cmd === 'kt_selftest_site') return Promise.resolve(siteAct(args.o)); if (cmd === 'kt_selftest_fontwin') { const w = (D.fw || {})[args.o.id]; if (w && args.o.act === 'close') { w.open = false; w.ok({ files: w.files.slice() }); } return Promise.resolve(true); } if (cmd === 'kt_selftest_browse') return Promise.resolve(brAct(args.o)); return Promise.resolve(cmd === 'kt_boot_times' ? { paint: 180, ready: 420, now: 900, line: 'paint 180 ms · ready 420 ms', colourAtStart: true } : cmd === 'kt_selftest_icon' ? { png: kt2.__icon() ? 9 : null, ico: [], dir: '/c', last: { window: true }, setIcon: true } : cmd === 'kt_selftest_write' ? kt2.__write(args) : cmd === 'kt_selftest_updatedl' ? { size: cfg.largeSize, resumedFrom: 1048576, ok: true, refused: 'kt-update:checksum', removedWhenRefused: true, noChecksum: 'kt-update:nochecksum', kind: 'bare', file: null } : undefined); }, doc, now: () => Date.now() };
    { const inv0 = env.invoke; env.invoke = (cmd, args) => (cmd === 'kt_selftest_screen' ? (sent2.push({ cmd, args }), Promise.resolve().then(() => SCR.act(args.o))) : inv0(cmd, args)); env.pixels = SCR.pixels; }
    // (The hybrid — hybridtest.rs, notifier.rs, mediawatch.rs, cookiecarry.rs, packadopt.rs — as their rules answer: the
    // notice's click sent as kt:openTask, the probe naming /h/clip a video, a made-up cookie set, the stand-ins taken.)
    {
      const HB = 'http://127.0.0.1:9'; const opened = []; const cold = []; kt2.onOpenTask = (cb) => { opened.push(cb); cold.splice(0).forEach((id) => setTimeout(() => cb(id), 1)); return () => { opened.splice(opened.indexOf(cb), 1); }; };
      const tell = (id) => setTimeout(() => opened.forEach((f) => f(id)), 3);
      const hyb = (o) => (o.act === 'server' ? { base: HB, other: 'http://localhost:10' } : o.act === 'state' ? { notice: '', media: 'the header probe only', cookieSet: true, cookieRead: true, notifyWait: false, webviewGtk: false, wv2: cfg.os === 'win32', original: { notice: { winrt: false, macUnc: false }, watch: cfg.os === 'win32', gtkFound: false } }
        : o.act === 'coldClick' ? (cold.push(o.id), true) : o.act === 'seen' ? [[HB + '/h/clip', 'video']]
        : o.act === 'domainCookie' ? { set: 1, failed: 0, onHost: true, onSub: false, scope: 'host-only', storedHost: ['kt-gap.localhost'], storedSub: [] }
        : o.act === 'probe' ? { added: 1, links: [{ href: HB + '/h/clip', text: '', kind: 'video' }], how: 'the header probe only' } : o.act === 'hits' ? 0
        : o.act === 'cookies' ? { result: { set: 1, skipped: 2, failed: 0, api: true }, wrong: { set: 0 }, gone: true, wrongGone: true, inStore: true, sessionLeft: true, expiredLeft: true, api: true, readApi: true }
        : o.act === 'adopt' ? { taken: { 'yt-dlp': 'taken', 'gallery-dl': 'taken', ffmpeg: 'taken', listsRead: true }, refused: { 'yt-dlp': 'not the listed program', 'gallery-dl': 'not the listed program', ffmpeg: 'no digest', listsRead: true }, gallery: true, ytSame: true, gdlSame: true, ffSame: true, marker: '7.1-test', stamp: true, leftNone: true, electronKept: true } : undefined);
      const inv1 = env.invoke;
      env.invoke = (cmd, args) => {
        if (cmd === 'kt_selftest_hybrid') { sent2.push({ cmd, args }); return Promise.resolve(hyb(args.o)); }
        if (cmd === 'kt_selftest_desk' && args.o.act === 'notifyClick') { sent2.push({ cmd, args }); tell(args.o.id); return Promise.resolve(true); }
        if (cmd === 'kt_selftest_desk' && args.o.act === 'notifyNative') { sent2.push({ cmd, args }); return Promise.resolve({ native: false, how: 'no notification server' }); }
        if (cmd === 'kt_selftest_desk' && args.o.act === 'second' && /^kurokawatools:\/\/task\?id=/.test(args.o.args[0])) { sent2.push({ cmd, args }); tell(args.o.args[0].split('=')[1]); return Promise.resolve({ ended: true, code: 0 }); }
        if (cmd === 'kt_selftest_browse' && args.o.act === 'cmd' && D.br && /\/h\/page/.test(D.br.url)) { sent2.push({ cmd, args }); brTell({ kind: 'links', url: D.br.url, title: 'KT hybrid', links: [{ href: HB + '/h/clip', text: '', kind: 'video' }], ua: 'UA' }); return Promise.resolve(true); }
        return inv1(cmd, args);
      };
    }
    const res = JSON.parse(JSON.stringify(await lib.run(kt2, Object.assign({}, cfg, { part }), env)));
    const last = sent2[sent2.length - 1];
    assert.equal(last.cmd, 'kt_selftest_done');
    const failed = res.filter((r) => r.required && !r.ok).map((r) => `${r.name}: ${r.detail}`);
    if (!bad) assert.deepEqual(failed, [], 'self-test against a good fake' + (part ? ` (part ${part})` : ''));
    if (!bad) byPart[part] = res.map((r) => r.name).filter((n) => n !== 'self-test part' && n !== 'page error');
    if (part) continue;
    if (bad) assert.deepEqual(res.filter((r) => r.required && !r.ok).map((r) => r.name), ['http text + headers']);
    assert.equal(lib.verdict(res), bad ? 1 : 0);
    assert.ok(res.some((r) => r.name === 'remove' && r.ok) && res.some((r) => r.name === 'kt:tasks events' && r.ok));
    const p7 = res.filter((r) => /^archives:/.test(r.name));
    const p6r = res.filter((r) => /^desktop:/.test(r.name));   // (12 since DL1-C: «closing the window follows «Keep running in the background»»; 13 with FONTNET-G's font window; 14 with PC mpv's.)
    assert.ok(p6r.length === 14 && p6r.some((r) => /font window/.test(r.name)) && p6r.some((r) => /mpvAvailable/.test(r.name)) && p6r.every((r) => r.ok), 'the P6 checks against the pretend shell: ' + JSON.stringify(p6r.filter((r) => !r.ok)));
    const p7b = res.filter((r) => /^browser:/.test(r.name));
    assert.ok(p7b.length === 11 && p7b.filter((r) => r.name !== 'browser: the app\'s requests carry the browser\'s cookies').every((r) => r.ok), 'the P7 browser checks against the pretend browser: ' + JSON.stringify(p7b.filter((r) => !r.ok)));
    assert.ok(sent2.filter((c) => c.cmd === 'kt_selftest_desk').every((c) => c.args && c.args.o && typeof c.args.o.act === 'string'), 'kt_selftest_desk takes its object under «o»');
    assert.ok(p7.length === 8 && p7.filter((r) => r.required).every((r) => r.ok) && p7.filter((r) => !r.required).length === 3, 'the P7 checks against the pretend disk (the 7-Zip ones not required without wantSeven): ' + JSON.stringify(p7.filter((r) => r.required && !r.ok)));
    const p3 = res.filter((r) => /^(files|deletePath|archiveFree|font|megaDecrypt)/.test(r.name));
    assert.ok(p3.length >= 15 && p3.every((r) => r.ok), 'the P3 checks against the pretend disk: ' + JSON.stringify(p3.filter((r) => !r.ok)));
    assert.ok(sent2.some((c) => c.cmd === 'kt_selftest_progress'));
    const og = res.filter((r) => /^original:/.test(r.name));
    assert.ok(og.length === 3 && og.filter((r) => r.required).every((r) => r.ok) && og.some((r) => /kt_task_take/.test(r.name) && r.ok && r.required) && og.some((r) => /domain cookie/.test(r.name) && !r.required && !r.ok && /host-only/.test(r.detail)), 'the original system\'s checks against the pretend shell: ' + JSON.stringify(og));
    const hy = res.filter((r) => /^hybrid:/.test(r.name));
    assert.ok(hy.length === 8 && hy.filter((r) => !/reported/.test(r.name)).every((r) => r.ok) && hy.filter((r) => /reported/.test(r.name)).every((r) => !r.required), 'the hybrid\'s checks against the pretend shell: ' + JSON.stringify(hy.filter((r) => !r.ok)));
    assert.ok(sent2.some((c) => c.cmd === 'kt_selftest_desk' && c.args.o.act === 'second' && c.args.o.args[0] === 'kurokawatools://task?id=kt-hybrid-2'), 'the toast\'s click address driven through a second launch');
    const scr = res.filter((r) => /^screen:/.test(r.name));
    assert.ok(scr.length === 13 && scr.every((r) => r.ok), 'the screen translator\'s checks against the pretend screen: ' + JSON.stringify(scr.filter((r) => !r.ok)));
    // (A runner that was slow — the first drawn window taken one bar too low, the first «auto» with no caption in time —: the two
    // rows pass on their second attempt and SAY so; with a good screen no row does.)
    const retried = scr.filter((r) => /^PASSED ON RETRY/.test(r.detail));
    if (flaky) assert.deepEqual(retried.map((r) => r.name.replace(/^screen: ([a-z ]+).*/, '$1').trim()), ['a window the test draws', 'auto'], 'the slow screen: the two rows passed on retry, and said so: ' + JSON.stringify(scr.map((r) => [r.name, r.detail.slice(0, 80)])));
    else assert.equal(retried.length, 0, 'a good screen needs no retry: ' + JSON.stringify(retried));
  }
  {
    const whole = new Set(byPart[0]); const one = new Set(byPart[1]); const two = new Set(byPart[2]);
    assert.deepEqual([...new Set([...one, ...two])].sort(), [...whole].sort(), 'parts 1 + 2 = the whole run');
    const both = [...one].filter((n) => two.has(n));
    assert.ok(both.length > 0 && both.length < 25 && both.includes('bridge') && !both.some((n) => /^(stream|swarm|archives:|desktop:|browser:|transcode|yt-dlp)/.test(n)), 'only the common rows run twice: ' + both.join(', '));
    assert.ok([...two].some((n) => /^stream:/.test(n)) && [...two].some((n) => /^desktop:/.test(n)) && [...one].some((n) => /^archives:/.test(n)) && [...one].some((n) => /^files/.test(n)), 'each half has its own checks');
  }

  console.log(`tauribridge: ok (${SLICE.length} slice methods, ${BOOT.length} boot-safe, ${registered.length} commands)`);
})().catch((e) => { console.error(e); process.exit(1); });
