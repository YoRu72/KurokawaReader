// The Reader's Tauri shell, its bridge (desktop-tauri/bridge.js) against the Electron one (tests/support/electron-preload.cjs, frozen):
//  1. in plain node: the bridge has exactly the preload's names; each ported function sends the preload's arguments
//     under the command named after its channel (kr:a-b → kr_a_b); bytes come back as an ArrayBuffer, errors as
//     Errors, a page's text in its own charset; each stub answers as bridge.js documents and never reaches the IPC;
//     every command the bridge and the self-test call is registered in main.rs with the argument names they send;
//     the self-test script (desktop-tauri/selftest.js) is inert without its settings and passes / fails as it should
//     against a fake bridge;
//  2. in Chromium (Playwright): the built web app (dist/) with the bridge and a fake Tauri IPC that records each call
//     — the library renders with the computer's layout, a book opens in the reader, Settings open, no page errors, and
//     each ported function sends the right command and arguments from the page.
// Run after `node scripts/build.mjs`: node tests/tauribridge.cjs
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const http = require('node:http');
const Module = require('node:module');
const assert = require('node:assert/strict');

const ROOT = path.join(__dirname, '..');
const TAURI = path.join(ROOT, 'desktop-tauri');
const BRIDGE = fs.readFileSync(path.join(TAURI, 'bridge.js'), 'utf8');
// (Electron's app:titleBar — the channel both apps' shells share — is the Reader's kr_title_bar.)
// (And kr:appIcon, the one channel in camelCase, is kr_app_icon.)
const snake = (ch) => (ch === 'app:titleBar' ? 'kr_title_bar' : ch === 'kr:appIcon' ? 'kr_app_icon' : ch.replace(/^kr:/, 'kr_').replace(/-/g, '_'));

// --- Electron's preload, with a fake electron that records each invoke / send.
let eCalls = [];
function loadPreload() {
  let exposed = null;
  const fake = {
    contextBridge: { exposeInMainWorld: (n, o) => { if (n === 'kurokawaDesktop') exposed = o; /* (R6a: kurokawaHandover is tests/handover.cjs's) */ } },
    ipcRenderer: { invoke: (ch, ...a) => { eCalls.push({ ch, a }); return Promise.resolve(null); }, send: (ch, ...a) => { eCalls.push({ ch, a, send: true }); }, on() {}, removeListener() {}, removeAllListeners() {} },
    webFrame: { setZoomFactor() {} },
  };
  const orig = Module._load;
  Module._load = function (req, ...rest) { return req === 'electron' ? fake : orig.call(this, req, ...rest); };
  try { delete require.cache[require.resolve(path.join(ROOT, 'tests', 'support', 'electron-preload.cjs'))]; require(path.join(ROOT, 'tests', 'support', 'electron-preload.cjs')); } finally { Module._load = orig; }
  return exposed;
}

// --- the Tauri bridge, in a context with a fake window.__TAURI__.
let tCalls = []; let reply = () => null;
function loadBridge(boot, win) {
  const window = win || { __TAURI__: { core: { invoke: (cmd, args) => { tCalls.push({ cmd, args }); return Promise.resolve().then(() => reply(cmd, args)); } } } };
  if (boot) window.__KR_BOOT__ = boot;
  const ctx = vm.createContext({ window, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array, JSON, TextDecoder, atob, setTimeout, Number, isFinite, Math });
  vm.runInContext(BRIDGE, ctx, { filename: 'bridge.js' });
  return window;
}
const b64 = (bytes) => Buffer.from(bytes).toString('base64');

async function nodePart() {
  const pre = loadPreload();
  assert.ok(pre, 'preload exposed nothing');
  const win = loadBridge({ os: 'linux', arch: 'x64' });
  const kd = win.kurokawaDesktop; const stubs = win.__KR_BRIDGE_STUBS__; const leftOut = win.__KR_BRIDGE_LEFT_OUT__; const extra = win.__KR_BRIDGE_EXTRA__;
  assert.ok(kd, 'bridge defined no window.kurokawaDesktop');
  assert.ok(stubs && typeof stubs === 'object', 'bridge lists no stubs');
  assert.ok(leftOut && typeof leftOut === 'object', 'bridge lists no left-out names');

  // Names: the preload's, less those left out until their stage (the page then takes its own way: see bridge.js),
  // and this shell's extras (EXTRA: scanFolder, cancelDownload, menuText, saveFiles; printFile on a Mac and Linux), which
  // Electron's has not.
  assert.deepEqual([...extra], ['scanFolder', 'cancelDownload', 'menuText', 'saveFiles', 'printFile'], 'the bridge\'s extras');
  assert.deepEqual([...loadBridge({ os: 'win32' }).__KR_BRIDGE_EXTRA__], ['scanFolder', 'cancelDownload', 'menuText', 'saveFiles'], 'no printFile on Windows (WebView2 prints a PDF in a frame)');
  for (const k of extra) assert.ok(!(k in pre), `extra ${k} is a preload name`);
  const want = Object.keys(pre).filter((k) => !(k in leftOut));
  assert.deepEqual(Object.keys(kd).sort(), [...want, ...extra].sort(), 'bridge names ≠ preload names less the left-out ones, and the extras');
  assert.equal(kd.platform, 'linux');
  for (const k of want) assert.equal(typeof kd[k], typeof pre[k], `${k}: ${typeof kd[k]} ≠ ${typeof pre[k]}`);
  const fns = Object.keys(pre).filter((k) => typeof pre[k] === 'function');
  const ported = fns.filter((k) => !(k in stubs) && !(k in leftOut));
  for (const k of Object.keys(stubs)) { assert.ok(fns.includes(k), `stub ${k} is no preload function`); assert.match(stubs[k], /^R[2-6]$/, `${k}: stage`); assert.ok(!(k in leftOut), `${k} both a stub and left out`); }
  for (const k of Object.keys(leftOut)) { assert.ok(fns.includes(k), `left-out ${k} is no preload function`); assert.match(leftOut[k], /^(R6|fallback)$/, `${k}: stage`); }
  // (Since R6b no stub is left, and only printToPdf is left out — for good: the page's own picture PDF.)
  assert.deepEqual(Object.keys(leftOut).sort(), ['printToPdf']);
  assert.deepEqual(Object.keys(stubs), [], 'no stubs since R6b');
  assert.equal(leftOut.printToPdf, 'fallback');
  for (const k of Object.keys(stubs)) assert.equal(stubs[k], 'R6', `${k}: a stub of R6 only`);
  // (Left out only where the page tests for the name before using it — never one it calls straight away.)
  for (const k of ['onOpenFile']) assert.ok(!(k in leftOut), `${k} is called by the page without a test: it cannot be left out`);
  for (const k of ['onOpenFile', 'onOpenUrl']) assert.ok(!(k in stubs), `${k} is ported (R2), not a stub`);

  // Arguments: each ported function sends what the preload sends, under the command named after its channel.
  const samples = {
    readFile: ['/x/a.epub'], fileSize: ['/x/a.epub'], readTextFile: ['/x/sync.json'], writeTextFile: ['/x/sync.json', 'نص'],
    writeBinary: ['/x/b.bin', 'AAEC', true], scanDevice: [['epub', 'pdf']], pickFolder: [], archivePickDir: [], archivePickFile: [{ multiple: true }],
    openDefaultApps: [], titleBar: [{ act: 'minimize' }],
    // (Stage R3.)
    download: ['https://example.org/a b.epub', 'a b.epub', 'dl-1'], deleteDownload: ['/data/downloads/a.epub'], trashFile: ['/x/linked book.epub'], setDoh: ['cloudflare', 'example.com'], notify: [{ title: 'T', body: 'B', hash: '/read/1' }],
    // (Stage R4: the in-app browser.)
    openWebView: [{ url: 'https://example.org/', hidden: true, timeout: 25000 }], browserFetch: [{ url: 'https://example.org/a', method: 'POST', body: 'eHl6', bodyBase64: true, binary: true, openTimeout: 20000 }],
    browserReset: ['https://example.org/'], browserForget: ['https://example.org/', true],
    // (Stage R5: archives, the window, the clipboard's image.)
    archiveList: [{ path: '/x/a.zip', password: 'pw' }], archiveExtract: [{ id: 'j1', path: '/x/a.zip', dest: '/x/out', inPlace: true, replace: 'both', keepFree: 0 }], archiveCancel: ['j1'],
    archiveCreate: [{ id: 'j2', out: '/x/b.zip', inputs: ['/x/a.txt', '/x/dir'] }], archiveTest: [{ id: 'j3', path: '/x/a.zip' }], archiveRestore: [{ path: '/x/a.zip' }], archiveFree: [{ dir: '/x' }], archiveExisting: [{ dest: '/x', names: ['a', 'b'] }],
    setFullscreen: ['toggle'], setImmersive: [true], copyImage: ['iVBORw0KGgoAAAANSUhEUg=='], setProgress: [0.5],
    // (Stage R6b: the updater.)
    installUpdate: ['https://github.com/x/y/releases/download/v1.0.0/KurokawaReader-1.0.0-windows-x64-setup.exe', { beta: false, plain: false }], downloadUpdate: [{ beta: true }], installDownloadedUpdate: [],
  };
  const special = ['http', 'isPortable', 'onTitleBarState', 'onOpenFile', 'onOpenUrl', 'onDownloadProgress', 'addDownloadListener', 'appIcon', 'setZoom', 'onCommand', 'onArchiveProgress', 'onUpdateProgress'];
  assert.deepEqual([...Object.keys(samples), ...special].sort(), [...ported].sort(), 'samples ≠ ported functions');
  const sent = {};
  for (const m of Object.keys(samples)) {
    eCalls = []; tCalls = [];
    await pre[m](...samples[m]); await kd[m](...samples[m]);
    assert.equal(eCalls.length, 1, `${m}: preload calls`); assert.equal(tCalls.length, 1, `${m}: bridge calls`);
    const { ch, a } = eCalls[0]; const { cmd, args } = tCalls[0];
    assert.equal(cmd, snake(ch), `${m}: ${ch} → ${cmd}`);
    assert.deepEqual(JSON.parse(JSON.stringify(Object.values(args))), JSON.parse(JSON.stringify(a)), `${m}: arguments`);
    sent[cmd] = Object.keys(args);
  }
  // titleBar with nothing: { o: {} } (the state asked for).
  tCalls = []; await kd.titleBar(); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { o: {} });
  // onTitleBarState: the kr:titleBarState event's payloads to the callback, through Tauri's event API; its remover
  // ends the listening (also when it was set up after); without the event API, a remover alone.
  {
    const heard = []; let unlistened = 0; const listeners = [];
    const ew = loadBridge({ os: 'win32' }, { __TAURI__: { core: { invoke: () => Promise.resolve(null) }, event: { listen: (n, f) => { listeners.push([n, f]); return Promise.resolve(() => { unlistened++; }); } } } });
    const off = ew.kurokawaDesktop.onTitleBarState((st) => heard.push(st));
    await new Promise((r) => setTimeout(r, 5));
    assert.equal(listeners.length, 1); assert.equal(listeners[0][0], 'kr:titleBarState');
    listeners[0][1]({ event: 'kr:titleBarState', payload: { maximized: true } });
    assert.deepEqual(JSON.parse(JSON.stringify(heard)), [{ maximized: true }]);
    off(); assert.equal(unlistened, 1);
    listeners[0][1]({ payload: { maximized: false } }); assert.equal(heard.length, 1, 'heard after the remover');
    const off2 = ew.kurokawaDesktop.onTitleBarState(() => {}); off2(); await new Promise((r) => setTimeout(r, 5)); assert.equal(unlistened, 2, 'a remover called before the listening was set up');
    const none = kd.onTitleBarState(() => {}); assert.equal(typeof none, 'function'); none();
    assert.equal(win.__KR_SHELL__, 'tauri', 'the bridge marks the Tauri shell');
  }
  // onOpenFile / onOpenUrl (R2): what the shell keeps is taken at once (kr_open_take, kind file / url) and again on
  // each kr:openPending event; each file's bytes read by path (kr_read_file) and handed over as main.cjs's
  // kr:open-file payload, { name, data: ArrayBuffer }, with its path; links as their text; a take that fails is quiet; each noted in
  // __KR_OPEN_LOG__. Without the event API, the first take alone.
  {
    const queue = { file: [{ name: 'a ✓.epub', path: '/x/a ✓.epub' }], url: ['kurokawareader://open?to=%2F'] }; const sent3 = []; const listeners = [];
    const ow = loadBridge({ os: 'linux' }, { __TAURI__: {
      core: { invoke: (cmd, args) => { sent3.push({ cmd, args: JSON.parse(JSON.stringify(args)) }); if (cmd === 'kr_open_take') { const l = queue[args.kind]; queue[args.kind] = []; return Promise.resolve(l); } if (cmd === 'kr_read_file') return Promise.resolve(args.p.includes('bad') ? Promise.reject('ENOENT') : new Uint8Array([7, 8, 9])); if (cmd === 'kr_file_size') return Promise.resolve(args.p.includes('big') ? 3e9 : 3); return Promise.resolve(null); } },
      event: { listen: (n, f) => { listeners.push([n, f]); return Promise.resolve(() => {}); } },
    } });
    const files = []; const links = [];
    assert.equal(ow.kurokawaDesktop.onOpenFile((p) => files.push(p)), undefined);
    assert.equal(ow.kurokawaDesktop.onOpenUrl((u) => links.push(u)), undefined);
    const settle = () => new Promise((r) => setTimeout(r, 20));
    await settle();
    assert.deepEqual(listeners.map((l) => l[0]), ['kr:openPending', 'kr:openPending']);
    assert.equal(files.length, 1); assert.equal(files[0].name, 'a ✓.epub');
    assert.ok(Object.prototype.toString.call(files[0].data) === '[object ArrayBuffer]'); assert.deepEqual([...new Uint8Array(files[0].data)], [7, 8, 9]);
    assert.deepEqual(links, ['kurokawareader://open?to=%2F']);
    assert.deepEqual(sent3.filter((c) => c.cmd === 'kr_open_take').map((c) => c.args.kind).sort(), ['file', 'url']);
    assert.deepEqual(sent3.find((c) => c.cmd === 'kr_read_file').args, { p: '/x/a ✓.epub' });
    // (A second launch's file: the event → taken again; a file that cannot be read is noted, and handed over with why, for the page to say; `more` when others follow.)
    queue.file = [{ name: 'b.pdf', path: '/x/b.pdf' }, { name: 'bad.pdf', path: '/x/bad.pdf' }];
    listeners.forEach((l) => l[1]({ event: 'kr:openPending', payload: {} }));
    await settle();
    assert.deepEqual(files.map((f) => f.name), ['a ✓.epub', 'b.pdf', 'bad.pdf']);
    assert.deepEqual(JSON.parse(JSON.stringify(files.map((f) => [f.path, !!f.more, f.error ?? null]))), [['/x/a ✓.epub', false, null], ['/x/b.pdf', true, null], ['/x/bad.pdf', false, 'ENOENT']]); assert.equal(files[2].data, undefined);
    const byText = (l) => l.map((x) => JSON.stringify(x)).sort();
    assert.deepEqual(byText(JSON.parse(JSON.stringify(ow.__KR_OPEN_LOG__))), byText([{ kind: 'file', name: 'a ✓.epub', size: 3 }, { kind: 'url', url: 'kurokawareader://open?to=%2F' }, { kind: 'file', name: 'b.pdf', size: 3 }, { kind: 'file', name: 'bad.pdf', error: 'ENOENT' }]));
    // (Kinds the app does not list — `other` —: read all the same, for the page to look into; a big one's name alone, unread.)
    queue.file = [{ name: 'letter.doc', path: '/x/letter.doc', other: true }, { name: 'film.mkv', path: '/x/big/film.mkv', other: true }]; files.length = 0;
    listeners.forEach((l) => l[1]({ event: 'kr:openPending', payload: {} })); await settle();
    assert.deepEqual(files.map((f) => [f.name, f.data?.byteLength ?? null, f.error ?? null]), [['letter.doc', 3, null], ['film.mkv', null, null]]);
    assert.ok(!sent3.some((c) => c.cmd === 'kr_read_file' && c.args.p.includes('film')) && sent3.filter((c) => c.cmd === 'kr_file_size').length === 2, 'the size asked first, for these alone');
    // (No shell: quiet.)
    const quiet = loadBridge({ os: 'linux' }, { __TAURI__: { core: { invoke: () => Promise.reject('no') } } });
    assert.equal(quiet.kurokawaDesktop.onOpenFile(() => { throw new Error('called'); }), undefined); await settle();
    assert.equal(quiet.kurokawaDesktop.onOpenFile(), undefined);
    for (const k of ['onOpenFile', 'onOpenUrl']) { eCalls = []; pre[k](() => {}); assert.ok(eCalls.every((c) => c.ch === 'kr:ready'), `${k}: preload channels`); }
    sent.kr_open_take = ['kind'];
  }
  // Stage R3: setDoh's two forms (a provider kept; null and a host to try), download without an id, cancelDownload
  // (EXTRA) → kr_download_cancel { id }.
  for (const [a, want] of [[[null], { provider: null, test: null }], [[undefined, 'example.com'], { provider: null, test: 'example.com' }], [['off'], { provider: 'off', test: null }]]) { tCalls = []; await kd.setDoh(...a); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), want, 'setDoh ' + JSON.stringify(a)); }
  tCalls = []; await kd.download('u', 'n'); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { url: 'u', name: 'n', id: null });
  tCalls = []; await kd.cancelDownload('dl-1'); assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_download_cancel', args: { id: 'dl-1' } }]); sent.kr_download_cancel = ['id'];
  tCalls = []; await kd.notify(); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { o: {} });
  // Stage R4: openWebView with an address alone (the preload's {url}); browserForget without `all` (false);
  // browserFetch's body made text in the page's charset as http's is, left base64 when binary, via 'browser'.
  tCalls = []; await kd.openWebView('https://example.org/x'); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0])), { cmd: 'kr_open_webview', args: { o: { url: 'https://example.org/x' } } });
  eCalls = []; await pre.openWebView('https://example.org/x'); assert.deepEqual(eCalls[0].a, [{ url: 'https://example.org/x' }]);
  tCalls = []; await kd.browserForget('https://example.org/'); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { url: 'https://example.org/', all: false });
  reply = (cmd) => (cmd === 'kr_browser_fetch' ? { status: 403, url: 'https://example.org/a', headers: { 'content-type': 'text/html; charset=windows-1256', 'x-kr-lane': 'challenge' }, body: b64([0xe3, 0xd1, 0xcd, 0xc8, 0xc7]), via: 'browser' } : null);
  assert.deepEqual(JSON.parse(JSON.stringify(await kd.browserFetch({ url: 'https://example.org/a' }))), { status: 403, headers: { 'content-type': 'text/html; charset=windows-1256', 'x-kr-lane': 'challenge' }, body: 'مرحبا', url: 'https://example.org/a', via: 'browser' });
  assert.equal((await kd.browserFetch({ url: 'u', binary: true })).body, b64([0xe3, 0xd1, 0xcd, 0xc8, 0xc7]));
  reply = () => null;
  // onDownloadProgress / addDownloadListener: main.cjs's kr:download-progress to every listener through one Tauri
  // listening; onDownloadProgress first removes them all (the preload's removeAllListeners), addDownloadListener's
  // remover takes away its own; without the event API they are kept and the listening tried again later.
  {
    const listeners = [];
    const dw = loadBridge({ os: 'linux' }, { __TAURI__: { core: { invoke: () => Promise.resolve(null) }, event: { listen: (n, f) => { listeners.push([n, f]); return Promise.resolve(() => {}); } } } });
    const a = []; const b = []; const c = [];
    assert.equal(dw.kurokawaDesktop.onDownloadProgress((p) => a.push(p)), undefined);
    const offB = dw.kurokawaDesktop.addDownloadListener((p) => b.push(p));
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(listeners.map((l) => l[0]), ['kr:download-progress'], 'one listening');
    const fire = (p) => listeners[0][1]({ event: 'kr:download-progress', payload: p });
    fire({ id: 'x', pct: 5 }); assert.equal(a.length, 1); assert.equal(b.length, 1);
    offB(); fire({ id: 'x', pct: 6 }); assert.equal(a.length, 2); assert.equal(b.length, 1, 'heard after its remover');
    dw.kurokawaDesktop.addDownloadListener((p) => b.push(p));
    dw.kurokawaDesktop.onDownloadProgress((p) => c.push(p)); fire({ id: '', pct: 7 });
    assert.deepEqual([a.length, b.length, c.length], [2, 1, 1], 'onDownloadProgress removes every listener first');
    assert.equal(listeners.length, 1, 'still one listening');
    assert.equal(typeof kd.addDownloadListener(() => {}), 'function'); assert.equal(typeof kd.addDownloadListener(), 'function');
    for (const k of ['onDownloadProgress', 'addDownloadListener']) { eCalls = []; pre[k](() => {}); assert.ok(eCalls.length === 0, `${k}: the preload invokes nothing`); }
  }
  // Stage R5. appIcon: nothing → the one in force ({ o: {} }); { set: null } → reset; { set: url } → with the .ico's
  // sizes the page draws ([] where it cannot draw: here) — main.cjs's kr:appIcon; the preload sends the object as it is.
  for (const [a, want] of [[[], { o: {} }], [[{ set: null }], { o: { set: null } }], [[{ set: '' }], { o: { set: null } }], [[{ set: 'data:image/png;base64,AAAA' }], { o: { set: 'data:image/png;base64,AAAA', sizes: [] } }]]) {
    tCalls = []; await kd.appIcon(...a); assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_app_icon', args: want }], 'appIcon ' + JSON.stringify(a));
    eCalls = []; await pre.appIcon(...a); assert.deepEqual(eCalls.map((c) => c.ch), ['kr:appIcon']);
  }
  sent.kr_app_icon = ['o'];
  // setZoom: the preload's range (0.5–2) and nothing to wait for; the web view's zoom asked for (kr_set_zoom { f }).
  tCalls = []; assert.equal(kd.setZoom(1.25), undefined); assert.equal(kd.setZoom(3), undefined); assert.equal(kd.setZoom('x'), undefined);
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_set_zoom', args: { f: 1.25 } }]); sent.kr_set_zoom = ['f'];
  eCalls = []; pre.setZoom(1.25); assert.equal(eCalls.length, 0, 'the preload zooms in its own process');
  // setZoom on Linux: WebKitGTK answered set_zoom and the page saw nothing (its width the same) → the web view back at
  // 100 % and the page's CSS zoom from then on; where the width moves, the web view's zoom; elsewhere trusted at once.
  {
    const zoomRun = async (os, moves) => {
      const zc = []; const w = { innerWidth: 1000 };
      w.__TAURI__ = { core: { invoke: (cmd, args) => { zc.push(`${cmd} ${JSON.stringify(args)}`); if (cmd === 'kr_set_zoom' && moves) w.innerWidth = Math.round(1000 / args.f); return Promise.resolve(cmd === 'kr_set_zoom' ? true : null); } } };
      loadBridge({ os, arch: 'x64' }, w);
      w.kurokawaDesktop.setZoom(1.1); await new Promise((r) => setTimeout(r, 1000));
      w.kurokawaDesktop.setZoom(1.25); await new Promise((r) => setTimeout(r, moves ? 900 : 100));
      return { calls: zc.filter((c) => c.startsWith('kr_set_zoom')), way: w.__KR_ZOOM_WAY__ };
    };
    assert.deepEqual(await zoomRun('linux', false), { calls: ['kr_set_zoom {"f":1.1}', 'kr_set_zoom {"f":1}'], way: 'css' }, 'Linux, nothing seen: CSS zoom from then on');
    assert.deepEqual(await zoomRun('linux', true), { calls: ['kr_set_zoom {"f":1.1}', 'kr_set_zoom {"f":1.25}'], way: 'native' }, 'Linux, the width moved: the web view\'s zoom');
    assert.deepEqual(await zoomRun('win32', false), { calls: ['kr_set_zoom {"f":1.1}', 'kr_set_zoom {"f":1.25}'], way: 'native' }, 'Windows: trusted');
  }
  // setProgress without a number: taken away (-1); setFullscreen with a boolean: as it is.
  tCalls = []; kd.setProgress(); await kd.setFullscreen(false); assert.deepEqual(JSON.parse(JSON.stringify(tCalls.map((c) => c.args))), [{ p: -1 }, { v: false }]);
  // The window's changes one after another (a book closed and another opened: immersive off, then on; the zoom): each
  // sent once the one before has answered, so they cannot land out of order (Tauri runs async commands side by side).
  {
    const r0 = reply; let release = null;
    reply = (cmd, args) => (cmd === 'kr_immersive' && args.on === false ? new Promise((res) => { release = () => res(true); }) : r0(cmd, args));
    const seen = () => tCalls.map((c) => `${c.cmd} ${JSON.stringify(c.args)}`);
    tCalls = []; const off = kd.setImmersive(false); const on = kd.setImmersive(true); kd.setZoom(1);
    await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen(), ['kr_immersive {"on":false}'], 'nothing more sent before the first answers');
    release(); await off; await on; await new Promise((r) => setTimeout(r, 20));
    assert.deepEqual(seen(), ['kr_immersive {"on":false}', 'kr_immersive {"on":true}', 'kr_set_zoom {"f":1}']);
    reply = r0;
  }
  // onCommand / onArchiveProgress: the kr:command and kr:archive-progress events to the callback (onCommand answers
  // nothing, onArchiveProgress a remover — the preload's answers).
  {
    const listeners = [];
    const cw = loadBridge({ os: 'darwin' }, { __TAURI__: { core: { invoke: () => Promise.resolve(null) }, event: { listen: (n, f) => { listeners.push([n, f]); return Promise.resolve(() => {}); } } } });
    const cmds = []; const progs = [];
    assert.equal(cw.kurokawaDesktop.onCommand((c) => cmds.push(c)), undefined);
    const off = cw.kurokawaDesktop.onArchiveProgress((p) => progs.push(p)); assert.equal(typeof off, 'function');
    await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(listeners.map((l) => l[0]).sort(), ['kr:archive-progress', 'kr:command']);
    listeners.find((l) => l[0] === 'kr:command')[1]({ payload: 'search' }); listeners.find((l) => l[0] === 'kr:archive-progress')[1]({ payload: { id: 'j', done: 1, total: 2, file: 'a' } });
    off(); listeners.find((l) => l[0] === 'kr:archive-progress')[1]({ payload: { id: 'j', done: 2, total: 2, file: '' } });
    assert.deepEqual(cmds, ['search']); assert.deepEqual(JSON.parse(JSON.stringify(progs)), [{ id: 'j', done: 1, total: 2, file: 'a' }]);
    for (const k of ['onCommand', 'onArchiveProgress']) { eCalls = []; pre[k](() => {}); assert.equal(eCalls.length, 0, `${k}: the preload invokes nothing`); }
  }
  // menuText (EXTRA): kr_menu { labels }; printFile (EXTRA, a Mac and Linux): kr_print_file { b64, name }.
  tCalls = []; await kd.menuText({ file: 'File' }); await kd.printFile('JVBERi0=', 'a.pdf');
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_menu', args: { labels: { file: 'File' } } }, { cmd: 'kr_print_file', args: { b64: 'JVBERi0=', name: 'a.pdf' } }]);
  sent.kr_menu = ['labels']; sent.kr_print_file = ['b64', 'name'];
  // saveFiles (EXTRA): PDF → Word «In a folder» — kr_save_files { o } (the step and its arguments in o).
  tCalls = []; reply = () => ({ items: [], newDirs: [] }); await kd.saveFiles({ op: 'plan', dir: '/d', items: [{ rel: 'a.docx', size: 1, sha: 'x' }] });
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_save_files', args: { o: { op: 'plan', dir: '/d', items: [{ rel: 'a.docx', size: 1, sha: 'x' }] } } }]); reply = () => null;
  sent.kr_save_files = ['o'];

  // scanFolder (EXTRA): the scan's walk in one folder → kr_scan_folder { p, exts }.
  tCalls = []; reply = () => ({ root: '/r', files: [], truncated: false });
  assert.deepEqual(JSON.parse(JSON.stringify(await kd.scanFolder('/r', ['EPUB', 3]))), { root: '/r', files: [], truncated: false });
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls)), [{ cmd: 'kr_scan_folder', args: { p: '/r', exts: ['EPUB', '3'] } }]);
  sent.kr_scan_folder = ['p', 'exts']; reply = () => null;
  // isPortable: answered here (this build is never Electron's portable .exe), no IPC.
  tCalls = []; assert.equal(await kd.isPortable(), false); assert.equal(tCalls.length, 0);
  // (R6b: the portable zip of this build says so — window.__KR_BOOT__.kind, from update.rs.)
  assert.equal(await loadBridge({ os: 'win32', arch: 'x64', kind: 'portable' }).kurokawaDesktop.isPortable(), true);
  // onUpdateProgress (R6b): the kr:update-progress event's payloads to the callback; a new callback replaces the last
  // (the preload's removeAllListeners); nothing invoked, nothing answered.
  {
    const listeners = []; const heard = [];
    const uw = loadBridge({ os: 'win32' }, { __TAURI__: { core: { invoke: () => Promise.resolve(null) }, event: { listen: (n, f) => { listeners.push([n, f]); return Promise.resolve(() => {}); } } } });
    assert.equal(uw.kurokawaDesktop.onUpdateProgress((p) => heard.push(['a', p.pct])), undefined);
    uw.kurokawaDesktop.onUpdateProgress((p) => heard.push(['b', p.pct]));
    assert.deepEqual(listeners.filter((l) => l[0] === 'kr:update-progress').length, 1, 'one listening');
    listeners.find((l) => l[0] === 'kr:update-progress')[1]({ payload: { pct: 40, got: 4, total: 10, speed: 1 } });
    assert.deepEqual(heard, [['b', 40]]);
  }
  // writeBinary: append is a boolean, as the preload's !!append.
  tCalls = []; await kd.writeBinary('/p', 'AA'); assert.equal(tCalls[0].args.append, false);
  // archivePickFile with nothing: { multiple: false }.
  tCalls = []; await kd.archivePickFile(); assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { o: { multiple: false } });

  // http: kr:http's channel, accept-encoding left to the shell, the body always asked for as base64 and made text
  // here in the page's charset (Content-Type, else <meta>, else UTF-8); binary answers passed as they came.
  eCalls = []; tCalls = [];
  const req = { url: 'https://example.org/a', method: 'POST', headers: { 'Accept-Encoding': 'gzip', 'x-a': 'b' }, body: 'eHl6', bodyBase64: true };
  await pre.http(req);
  reply = () => ({ status: 200, url: 'https://example.org/a', headers: { 'content-type': 'text/html; charset=windows-1256' }, body: b64([0xe3, 0xd1, 0xcd, 0xc8, 0xc7]) });
  let r = await kd.http(req);
  assert.equal(snake(eCalls[0].ch), tCalls[0].cmd);
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { o: { url: 'https://example.org/a', method: 'POST', headers: { 'x-a': 'b' }, binary: true, body: 'eHl6', bodyBase64: true } });
  sent.kr_http = Object.keys(tCalls[0].args);
  assert.deepEqual(JSON.parse(JSON.stringify(r)), { status: 200, headers: { 'content-type': 'text/html; charset=windows-1256' }, body: 'مرحبا', url: 'https://example.org/a' });
  tCalls = [];
  reply = () => ({ status: 200, url: 'u', headers: { 'content-type': 'text/html' }, body: b64([...Buffer.from('<meta charset="windows-1256">'), 0xe3]) });
  assert.equal((await kd.http({ url: 'u' })).body, '<meta charset="windows-1256">م');
  assert.deepEqual(JSON.parse(JSON.stringify(tCalls[0].args)), { o: { url: 'u', method: 'GET', headers: {}, binary: true } });
  reply = () => ({ status: 200, url: 'u', headers: {}, body: b64(Buffer.from('نص ✓')) });
  assert.equal((await kd.http({ url: 'u' })).body, 'نص ✓');
  reply = () => ({ status: 200, url: 'u', headers: { 'content-type': 'text/plain; charset=x-no-such-charset' }, body: b64(Buffer.from('نص')) });
  assert.equal((await kd.http({ url: 'u' })).body, 'نص');
  reply = () => ({ status: 201, url: 'u', headers: { 'content-type': 'text/plain; charset=windows-1256' }, body: 'AAEC' });
  r = await kd.http({ url: 'u', binary: true });
  assert.equal(r.body, 'AAEC'); assert.equal(r.status, 201);

  // Bytes: an ArrayBuffer whatever the IPC handed back.
  for (const form of [new Uint8Array([1, 2, 3]), [1, 2, 3], new Uint8Array([9, 1, 2, 3]).subarray(1), new Uint8Array([1, 2, 3]).buffer]) {
    reply = (cmd) => (cmd === 'kr_read_file' ? form : null);
    const got = await kd.readFile('/x');
    assert.ok(got instanceof ArrayBuffer || Object.prototype.toString.call(got) === '[object ArrayBuffer]', 'readFile: not an ArrayBuffer');
    assert.deepEqual([...new Uint8Array(got)], [1, 2, 3]);
  }
  // Errors: a command's string error becomes an Error with that message.
  reply = () => Promise.reject('boom');
  await assert.rejects(kd.fileSize('/x'), (e) => e instanceof Error && e.message === 'boom');

  // Stubs: never the IPC; each answers as STUBS says (and the way the page copes with — see PORTING.md).
  tCalls = [];
  const answers = {};
  const rejecting = [];
  const sync = [];
  const removers = [];
  assert.deepEqual([...Object.keys(answers), ...rejecting, ...sync, ...removers].sort(), Object.keys(stubs).sort(), 'every stub is checked');
  for (const [k, v] of Object.entries(answers)) assert.deepEqual(JSON.parse(JSON.stringify({ v: await kd[k]() })), JSON.parse(JSON.stringify({ v })), `${k}()`);
  for (const k of rejecting) await assert.rejects(kd[k]({}), (e) => e instanceof Error && new RegExp(`^${k} is not in this preview build yet \\(Tauri stage ${stubs[k]}\\)$`).test(e.message), k);
  for (const k of sync) assert.equal(kd[k](() => undefined), undefined, k);
  for (const k of removers) { const off = kd[k](() => undefined); assert.equal(typeof off, 'function', k); off(); }
  assert.equal(tCalls.length, 0, 'a stub reached the IPC');

  // Without IPC at all: a clear rejection, not a TypeError at load.
  const bare = loadBridge(null, {});
  await assert.rejects(bare.kurokawaDesktop.fileSize('/x'), /IPC/);
  assert.equal(bare.kurokawaDesktop.platform, '');
  // Through __TAURI_INTERNALS__ when window.__TAURI__ is not (yet) there.
  const icalls = [];
  const iwin = loadBridge({ os: 'win32' }, { __TAURI_INTERNALS__: { invoke: (cmd, args) => { icalls.push({ cmd, args }); return Promise.resolve(5); } } });
  assert.equal(await iwin.kurokawaDesktop.fileSize('C:\\a'), 5); assert.deepEqual(JSON.parse(JSON.stringify(icalls)), [{ cmd: 'kr_file_size', args: { p: 'C:\\a' } }]);
  assert.equal(iwin.kurokawaDesktop.platform, 'win32');
  // Loaded twice (a reload keeps none, but an iframe of the same page could): the first stays.
  const again = loadBridge({ os: 'linux' }); const first = again.kurokawaDesktop; vm.runInContext(BRIDGE, vm.createContext({ window: again, Promise, Object, Array, String, Error, ArrayBuffer, Uint8Array, JSON, TextDecoder, atob }));
  assert.equal(again.kurokawaDesktop, first);

  // Rust: every command the bridge and the self-test call is registered, with the argument names they send.
  const src = path.join(TAURI, 'src-tauri', 'src');
  const main = fs.readFileSync(path.join(src, 'main.rs'), 'utf8');
  const registered = [...main.matchAll(/(?:commands|selftest|enginetest|titlebar|openfile|browser|archives|appicon|winbits|menu|update|boot|savefiles)::(kr_\w+)/g)].map((m) => m[1]);
  const params = {};
  for (const file of ['commands.rs', 'selftest.rs', 'enginetest.rs', 'titlebar.rs', 'openfile.rs', 'browser.rs', 'archives.rs', 'appicon.rs', 'winbits.rs', 'menu.rs', 'update.rs', 'boot.rs', 'savefiles.rs']) {
    const rs = fs.readFileSync(path.join(src, file), 'utf8');
    for (const m of rs.matchAll(/#\[tauri::command\]\s*pub async fn (kr_\w+)\(([^)]*)\)/g)) params[m[1]] = m[2].split(',').map((x) => x.trim()).filter(Boolean).filter((x) => !/:\s*(AppHandle|tauri::Window)$/.test(x)).map((x) => x.split(':')[0].trim());
  }
  assert.deepEqual([...registered].sort(), Object.keys(params).sort(), 'main.rs registers ≠ the commands the Rust files define');
  // (Stage R5: the 7-Zip resources bundled, the PNG reader and deflate crates named.)
  const confR5 = JSON.parse(fs.readFileSync(path.join(TAURI, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  assert.deepEqual(confR5.bundle.resources, { '../7zip/': '7zip/' }, '7-Zip bundled as resources/7zip/');
  assert.ok(fs.existsSync(path.join(TAURI, '7zip', 'README.txt')), 'the 7zip folder kept');
  const cargoR5 = fs.readFileSync(path.join(TAURI, 'src-tauri', 'Cargo.toml'), 'utf8');
  assert.match(cargoR5, /^tauri = \{ version = "2", features = \["image-png"\] \}$/m); assert.match(cargoR5, /^flate2 = "1"$/m);
  // (Stage R4: only the main window may call the app's commands; a browser window kr_browser_deliver alone.)
  assert.match(main, /\.invoke_handler\(main_only\(tauri::generate_handler!\[/, 'the commands guarded (main_only)');
  assert.match(main, /let allowed = label == "main" \|\| \(label\.starts_with\(browser::PREFIX\) && command == browser::DELIVER\);/);
  assert.match(fs.readFileSync(path.join(src, 'browser.rs'), 'utf8'), /pub const DELIVER: &str = "kr_browser_deliver";/);
  const caps = JSON.parse(fs.readFileSync(path.join(TAURI, 'src-tauri', 'capabilities', 'default.json'), 'utf8'));
  assert.deepEqual(caps.windows, ['main'], 'capabilities for the main window only');
  // (The notification plugin's script asks is_permission_granted at every load: refused by the ACL, a page error.)
  assert.ok(caps.permissions.includes('notification:default'), 'the notification plugin\'s permissions granted to the main window');
  assert.match(main, /browser::on_event\(window, event\)/, 'browser windows closed with the main one');
  // (Stage R2's plugin, registered first, and the files the system hands the app: the launch's own, a Mac's.)
  assert.match(main, /let mut builder = tauri::Builder::default\(\);\s*\/\/[^\n]*\n(?:\s*\/\/[^\n]*\n)*\s*if openfile::single_instance_possible\(\) \{\s*builder = builder\.plugin\(tauri_plugin_single_instance::init\(/, 'single-instance registered first');
  assert.match(main, /openfile::at_start\(&handle\)/); assert.match(main, /RunEvent::Opened \{ urls \}/);
  const cargo = fs.readFileSync(path.join(TAURI, 'src-tauri', 'Cargo.toml'), 'utf8');
  assert.match(cargo, /^tauri-plugin-single-instance = "2"$/m); assert.match(cargo, /^name = "KurokawaReader"$/m);
  // (The kinds of file the system opens with the app: the Electron build's list — frozen in tests/support/electron-file-associations.json — and, since, Kindle's and the audiobook.)
  const conf = JSON.parse(fs.readFileSync(path.join(TAURI, 'src-tauri', 'tauri.conf.json'), 'utf8'));
  const eAssoc = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'support', 'electron-file-associations.json'), 'utf8'));
  assert.deepEqual(conf.bundle.fileAssociations.map((a) => [a.ext.join(','), a.name, a.role, a.mimeType || null]), [...eAssoc.map((a) => [a.ext, a.name, a.role, a.mimeType || null]), ['mobi', 'Mobipocket book', 'Viewer', 'application/x-mobipocket-ebook'], ['azw3', 'Kindle book', 'Viewer', 'application/vnd.amazon.mobi8-ebook'], ['m4b', 'Audiobook', 'Viewer', 'audio/x-m4b']], 'file associations');
  assert.deepEqual(conf.plugins['deep-link'].desktop.schemes, ['kurokawareader']);
  // (openargs.rs's DOC_EXT holds the Electron build's, frozen here; that it is every kind the app opens: openkinds.cjs.)
  const docExt = 'epub|pdf|docx|xlsx|pptx|txt|md|markdown|html?|fb2|odt|cbz|cbr|cb7|cbt|csv|tsv|jpe?g|png|gif|webp|ttf|otf|woff2?|zip|rar|7z|tar';
  const expand = (alt) => alt.split('|').flatMap((x) => (x === 'jpe?g' ? ['jpg', 'jpeg'] : x === 'html?' ? ['html', 'htm'] : x === 'woff2?' ? ['woff', 'woff2'] : [x]));
  const rsExt = [...fs.readFileSync(path.join(src, 'openargs.rs'), 'utf8').match(/pub const DOC_EXT: \[&str; \d+\] = \[([\s\S]*?)\];/)[1].matchAll(/"(\w+)"/g)].map((m) => m[1]);
  assert.deepEqual(expand(docExt).filter((x) => !rsExt.includes(x)), [], 'openargs.rs DOC_EXT lacks a kind of the Electron build\'s frozen list');
  assert.equal(Number(/DOC_EXT: \[&str; (\d+)\]/.exec(fs.readFileSync(path.join(src, 'openargs.rs'), 'utf8'))[1]), rsExt.length);
  for (const [cmd, ks] of Object.entries(sent)) {
    assert.ok(registered.includes(cmd), `${cmd} not registered in main.rs`);
    assert.deepEqual([...ks].sort(), [...params[cmd]].sort(), `${cmd}: bridge sends ${ks}, Rust takes ${params[cmd]}`);
  }
  for (const c of ['kr_folder_pick', 'kr_archive_pick_dir', 'kr_default_apps']) assert.deepEqual(params[c], [], `${c} takes no argument`);
  // (One-word argument names only: Tauri maps a JS key to a snake_case parameter by camelCase, so a two-word name
  // would have to be sent as camelCase — none is used.)
  for (const [cmd, ks] of Object.entries(params)) for (const k of ks) assert.match(k, /^[a-z0-9]+$/, `${cmd}: argument ${k}`);
  const stSrc = fs.readFileSync(path.join(TAURI, 'selftest.js'), 'utf8');
  for (const m of stSrc.matchAll(/invoke\('(kr_\w+)', \{([^}]*)\}/g)) {
    const keys = m[2].split(',').map((x) => x.trim().split(':')[0].trim()).filter(Boolean);
    assert.ok(registered.includes(m[1]), `selftest.js calls ${m[1]}, which main.rs does not register`);
    assert.deepEqual([...keys].sort(), [...params[m[1]]].sort(), `selftest.js: ${m[1]} sends ${keys}, Rust takes ${params[m[1]]}`);
  }

  // The self-test script: inert without its settings; its list of names is the preload's; its verdict; a full run
  // against a fake bridge passes, and fails when one answer is wrong.
  const sw = { addEventListener() { throw new Error('should be inert'); } };
  vm.runInContext(stSrc, vm.createContext({ window: sw, Promise, Object, Array, String, Error, JSON, Uint8Array, Date, setTimeout, clearTimeout, unescape, encodeURIComponent, atob }));
  const lib = sw.__KR_SELFTEST_LIB__;
  assert.ok(lib && typeof lib.run === 'function', 'selftest.js exposes its lib');
  assert.equal(sw.__KR_SELFTEST_STARTED__, undefined);
  assert.deepEqual([...lib.NAMES].sort(), Object.keys(pre).sort(), 'selftest.js NAMES ≠ preload names');
  assert.equal(lib.verdict([]), 1);
  assert.equal(lib.verdict([{ ok: true }, { ok: false, required: false }]), 0);
  assert.equal(lib.verdict([{ ok: true }, { ok: false }]), 1);
  assert.equal(lib.join('C:\\T\\', 'a', 'win32'), 'C:\\T\\a');
  assert.equal(lib.join('/tmp/', 'a', 'linux'), '/tmp/a');
  assert.deepEqual([...lib.utf8('a✓ن')], [...Buffer.from('a✓ن')]);
  assert.ok(lib.sameBytes(new Uint8Array([1, 2]).buffer, [1, 2]) && !lib.sameBytes([1], [1, 2]));
  const bigBytes = Buffer.from([...Array(3000).keys()].map((i) => (i * 7) & 255)); const largeBytes = Buffer.concat([bigBytes, bigBytes]);
  const cfg = { base: 'http://127.0.0.1:1', temp: '/tmp', home: '/home/u', text: 'T ✓', gzText: 'G', latinText: 'مرحبا بالعالم', binB64: Buffer.from([...Array(256).keys()]).toString('base64'), os: 'linux', version: '0.61.0', minWidth: 420, minHeight: 600, bigSize: bigBytes.length, bigCrc: lib.crc32(bigBytes), largeSize: largeBytes.length, largeCrc: lib.crc32(largeBytes), cookie: 'jar-ok', dohHost: 'kr-doh-selftest.test',
    site: { title: 'KR test site', cookie: 'signed-in', token: 'kr-token-1', fileName: 'kr-selftest-download.epub', fileSize: 37 }, browser: { ownProfile: true, cookieRead: true, cookieAll: true, cookieDelete: true, clearAll: true, downloads: true } };
  // (testserver.rs's CRC-32 is the self-test's: «123456789» → CBF43926.)
  assert.equal(lib.crc32(Buffer.from('123456789')), 0xCBF43926); assert.equal(lib.crc32(new Uint8Array([1, 2]).buffer), lib.crc32([1, 2]));
  const releases = JSON.parse(fs.readFileSync(path.join(ROOT, '..', '..', 'shared', 'shell-rs', 'src', 'testserver.rs'), 'utf8').match(/pub const RELEASES: &str = r#"([\s\S]*?)"#;/)[1]);
  assert.equal(releases.length, 5, 'testserver.rs RELEASES parses as five releases');
  const zipOf = (ent) => lib.zipStored(ent.map(([n, b]) => [n, [...b]]));
  function fakeKd(bad) {
    const disk = new Map(); const dirs = new Set();
    const tb = { platform: 'linux', height: 32, own: true, wanted: true, controls: 'own', maximized: false, fullscreen: false, focused: true }; const tbSubs = [];
    const fake = loadBridge({ os: 'linux' }, { __TAURI__: { core: { invoke: () => Promise.reject('fake') } } }).kurokawaDesktop;
    // (Stage R3: a jar, a resolver, the downloads folder and its listeners, as the shell keeps them.)
    const jar = new Map(); let doh = 'off'; let dnsCount = 0; let dls = []; const running = new Map();
    // (Stage R4: the browser's cookies — shared with the jar as the shell shares them —, its lanes and windows.)
    const bjar = new Map(); const lanes = new Set(); const wins = new Set(); let browsePending = null;
    // (Stage R5: archives as a made-up container — real zips the test writes itself are read from their directory —,
    // the icon, the window, the clipboard, the shell's commands.)
    const aListeners = []; const cmdListeners = []; let icon = null; let clip = null;
    const fakeArc = (format, entries, pw) => Buffer.from('FAKEARC' + JSON.stringify({ format, pw: pw || null, entries: entries.map(([n, b]) => [n, Buffer.from(b).toString('base64')]) }));
    const under = (root) => [...disk.keys()].filter((k) => k.startsWith(root + '/'));
    const gather = (inputs) => { const out = []; for (const i of inputs) { if (disk.has(i)) out.push([path.posix.basename(i), disk.get(i)]); else for (const k of under(i)) out.push([path.posix.basename(i) + k.slice(i.length), disk.get(k)]); } return out; };
    const readArc = (p, password) => {
      const b = disk.get(p); if (!b) throw new Error('ENOENT');
      if (b[0] === 0x50 && b[1] === 0x4b) { const e = b.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])); const n = b.readUInt16LE(e + 10); let q = b.readUInt32LE(e + 16); const entries = []; for (let i = 0; i < n; i++) { const nl = b.readUInt16LE(q + 28); const name = b.toString('utf8', q + 46, q + 46 + nl); const off = b.readUInt32LE(q + 42); const len = b.readUInt32LE(q + 20); const lnl = b.readUInt16LE(off + 26); entries.push([name, b.subarray(off + 30 + lnl, off + 30 + lnl + len)]); q += 46 + nl; } return { format: 'zip', entries, enc: false }; }
      const o = JSON.parse(b.toString().slice(7));
      if (o.pw && o.format === '7z' && password !== o.pw) throw new Error(password ? 'wrongPassword' : 'passwordNeeded');
      return { format: o.format, entries: o.entries.map(([n, x]) => [n, Buffer.from(x, 'base64')]), enc: !!o.pw };
    };
    const outside = (n) => n.startsWith('/') || /(^|\/)\.\.(\/|$)/.test(n);
    const tell = (p) => aListeners.slice().forEach((f) => f(p));
    const privateAnswer = () => (bjar.get('kr_site') === 'signed-in' ? { status: 200, body: 'signed-in;clearance=' + (bjar.has('cf_clearance') ? 1 : 0) + ';ua=UA' } : { status: 401, body: 'signed out' });
    const share = () => { for (const [k, v] of bjar) jar.set(k, v); };
    const emit = (p) => dls.slice().forEach((f) => f(p));
    const safe = (n) => String(n).replace(/[\\/:*?"<>|]/g, '_');
    return Object.assign({}, fake, {
      platform: 'linux',
      writeTextFile: async (p, t) => { disk.set(p, Buffer.from(t)); return true; },
      readTextFile: async (p) => (disk.has(p) ? disk.get(p).toString() : null),
      fileSize: async (p) => (disk.has(p) ? disk.get(p).length : -1),
      readFile: async (p) => { if (!disk.has(p)) throw new Error('ENOENT'); const b = disk.get(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); },
      writeBinary: async (p, s, append) => { const add = Buffer.from(s, 'base64'); disk.set(p, append && disk.has(p) ? Buffer.concat([disk.get(p), add]) : add); return true; },
      scanDevice: async (exts) => ({ root: '/home/u', truncated: false, files: [...disk.keys()].filter((p) => exts.some((e) => p.toLowerCase().endsWith('.' + e.toLowerCase()))).map((p) => ({ path: p, name: path.posix.basename(p), size: disk.get(p).length })) }),
      scanFolder: async (root, exts) => { if (!dirs.has(root)) throw new Error('not a folder: ' + root); return { root, truncated: false, files: [...disk.keys()].filter((p) => p.startsWith(root + '/') && exts.some((e) => p.toLowerCase().endsWith('.' + e.toLowerCase()))).map((p) => ({ path: p, name: path.posix.basename(p), size: disk.get(p).length })) }; },
      http: async (o) => {
        if (o.url.startsWith('http://' + cfg.dohHost + ':1/')) { if (!/^http:\/\/127/.test(doh)) throw new Error('dns error: failed to lookup address'); dnsCount++; return { status: 200, url: o.url, headers: {}, body: cfg.text }; }
        const u = o.url.slice(cfg.base.length);
        const hs = {}; for (const [k, v] of Object.entries(o.headers || {})) hs[k.toLowerCase()] = v;
        if (u === '/cookie/set') { jar.set('kr_test', cfg.cookie); return { status: 200, url: o.url, headers: { 'set-cookie': 'kr_test=jar-ok; Path=/, kr_away=1; Path=/elsewhere' }, body: 'set' }; }
        if (u === '/cookie/echo' || u === '/cookie/hop') { if (u === '/cookie/hop') jar.set('kr_hop', '1'); return { status: 200, url: cfg.base + '/cookie/echo', headers: {}, body: [...jar].map(([k, v]) => k + '=' + v).join('; ') || '-' }; }
        if (u === '/chain/12') return { status: 200, url: cfg.base + '/text', headers: {}, body: cfg.text };
        if (u === '/headers') return { status: 200, url: o.url, headers: {}, body: Object.entries({ 'user-agent': 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0.0.0', ...hs }).map(([k, v]) => k + ': ' + v + '\n').join('') };
        if (u === '/dns-count') return { status: 200, url: o.url, headers: {}, body: String(dnsCount) };
        if (u === '/text' || u === '/redirect') return { status: 200, url: cfg.base + '/text', headers: { 'x-kt-test': '1', 'x-kt-multi': bad ? 'a' : 'a, b' }, body: cfg.text };
        if (u === '/gzip') return { status: 200, url: o.url, headers: {}, body: cfg.gzText };
        if (u === '/bin') return { status: 200, url: o.url, headers: {}, body: cfg.binB64 };
        if (u === '/echo') return { status: 200, url: o.url, headers: {}, body: String(o.method).toUpperCase() + ':' + (o.bodyBase64 ? Buffer.from(o.body, 'base64').toString() : o.body) };
        if (u === '/latin') return { status: 200, url: o.url, headers: {}, body: cfg.latinText };
        if (u === '/meta') return { status: 200, url: o.url, headers: {}, body: '<meta charset="windows-1256">' + cfg.latinText };
        if (u === '/releases') return { status: 200, url: o.url, headers: {}, body: JSON.stringify(releases) };
        if (u === '/site/private') return { status: jar.get('kr_site') === 'signed-in' ? 200 : 401, url: o.url, headers: {}, body: '' };
        return { status: 404, url: o.url, headers: {}, body: '' };
      },
      titleBar: async (o) => { o = o || {}; if (o.act === 'maximize') { tb.maximized = !tb.maximized; const st = { ...tb }; setTimeout(() => tbSubs.forEach((f) => f(st)), 3); } return { ...tb }; },
      onTitleBarState: (f) => { tbSubs.push(f); return () => { const i = tbSubs.indexOf(f); if (i >= 0) tbSubs.splice(i, 1); }; },
      setDoh: async (provider, test) => { if (provider != null) doh = String(provider); if (!test) return { provider: doh }; return { provider: doh, ok: false, error: 'no such host' }; },
      download: async (url, name, id) => {
        const p = '/data/downloads/' + safe(name); const u = url.slice(cfg.base.length);
        if (!/^\/(big|large)\//.test(u)) throw new Error('HTTP 404');
        const bytes = u.startsWith('/large/') ? largeBytes : bigBytes; const conns = u.startsWith('/large/') ? 6 : 1;
        let stop = false; running.set(id, () => { stop = true; });
        try {
          for (let got = 1000; got <= bytes.length; got += 1000) {
            await new Promise((r) => setTimeout(r, id === 'kr-st-3' ? 20 : 1));
            if (stop) throw new Error('cancelled');
            emit({ id, got, total: bytes.length, pct: Math.round((got / bytes.length) * 100), speed: 1, connections: conns });
            if (id === 'kr-st-3') got = 0;
          }
        } finally { running.delete(id); }
        disk.set(p, bytes); return p;
      },
      cancelDownload: async (id) => { const f = running.get(id); if (f) f(); return !!f; },
      deleteDownload: async (p) => { if (!/^\/data\/downloads\/[^/]+$/.test(p)) return false; return disk.delete(p); },
      onDownloadProgress: (f) => { dls = [f]; },
      addDownloadListener: (f) => { dls.push(f); return () => { dls = dls.filter((x) => x !== f); }; },
      notify: async () => true,
      openWebView: async (o) => {
        if (o.browse) { wins.add('b'); return new Promise((r) => { browsePending = () => { wins.delete('b'); r({ passed: true, blocked: false, title: '' }); }; }); }
        if (o.url === cfg.base + '/site/') { bjar.set('kr_site', 'signed-in'); bjar.set('kr_seen', '1'); bjar.set('cf_clearance', '1'); share(); return { passed: true, blocked: false, title: 'KR test site' }; }
        if (o.url === cfg.base + '/site/token') return { passed: true, blocked: false, title: 'KR landing', url: cfg.base + '/site/landing#access_token=kr-token-1' };
        return { passed: false, blocked: false, title: '' };
      },
      browserFetch: async (o) => {
        const u = o.url.startsWith(cfg.base) ? o.url.slice(cfg.base.length) : null;
        if (u === null) return { status: 403, headers: { 'content-type': 'text/html; charset=utf-8', 'cf-mitigated': 'challenge', 'x-kr-lane': 'challenge' }, body: '<html><head><title>Just a moment...</title></head><body></body></html>', url: o.url, via: 'browser' };
        lanes.add(cfg.base);
        if (u === '/site/private') { const a = privateAnswer(); return { status: a.status, headers: {}, body: a.body, url: o.url, via: 'browser' }; }
        if (u === '/bin') return { status: 200, headers: {}, body: cfg.binB64, url: o.url, via: 'browser' };
        if (u === '/echo') return { status: 200, headers: {}, body: 'POST:' + (o.bodyBase64 ? Buffer.from(o.body, 'base64').toString() : o.body), url: o.url, via: 'browser' };
        if (u.startsWith('/big/')) return { status: 200, headers: {}, body: bigBytes.toString('base64'), url: o.url, via: 'browser' };
        return { status: 404, headers: {}, body: '', url: o.url, via: 'browser' };
      },
      browserReset: async () => { lanes.clear(); return true; },
      browserForget: async (url, all) => {
        lanes.clear(); let n = 0;
        for (const k of [...bjar.keys()]) if (all || k === 'cf_clearance') { bjar.delete(k); n++; }
        for (const k of [...jar.keys()]) if (all || k === 'cf_clearance') jar.delete(k);
        return { cleared: all ? 1 : n };
      },
      _browserAct: (o) => {
        if (o.act === 'via') return { via: 'command' };
        if (o.act === 'forgetLeft') return { left: [] };
        if (o.act === 'cookies') return { names: [...bjar.keys()] };
        if (o.act === 'probe') return { tauri: 'object', internals: 'object', bridge: 'undefined', mode: 'ipc', appCommand: 'refused: kr_folder_read may not be called from this window', appCommand2: 'refused: x', browserCommand: 'refused: x', plugin: 'refused: not allowed', event: 'no answer' };
        if (o.act === 'click') { if (o.p === '#dl') { disk.set('/home/u/Downloads/kr-selftest-download.epub', Buffer.alloc(37)); return { found: true, href: cfg.base + '/site/' }; } return { found: true, href: cfg.base + '/site/popup' }; }
        if (o.act === 'downloads') return { downloads: disk.has('/home/u/Downloads/kr-selftest-download.epub') ? [{ url: cfg.base + '/site/file.epub', path: '/home/u/Downloads/kr-selftest-download.epub', ok: true }] : [] };
        if (o.act === 'windows') return { windows: [...wins], lanes: [...lanes] };
        if (o.act === 'close') { const n = wins.size; if (browsePending) { browsePending(); browsePending = null; } return { closed: n }; }
        return { error: 'unknown act' };
      },
      archiveList: async (o) => { const a = readArc(o.path, o.password); const u = a.entries.find(([n]) => outside(n)); return { format: a.format, entries: a.entries.map(([n, b]) => ({ path: n, size: b.length, dir: false })), total: a.entries.reduce((t, [, b]) => t + b.length, 0), encrypted: a.enc, inPlaceOk: a.format === 'zip' || a.format === 'tar', resumable: false, largest: 0, free: 1e9, ...(u ? { unsafe: u[0] } : {}) }; },
      archiveTest: async (o) => { const a = readArc(o.path, o.password); return { ok: true, files: a.entries.length, bad: [] }; },
      archiveExtract: async (o) => {
        let a; try { a = readArc(o.path, o.password); } catch (e) { throw new Error(o.password ? 'wrongPassword' : e.message); }
        const u = a.entries.find(([n]) => outside(n)); if (u) throw new Error('unsafePath ' + u[0]);
        a.entries.forEach(([n, b], i) => { disk.set(o.dest + '/' + n, Buffer.from(b)); tell({ id: o.id, done: i + 1, total: a.entries.length, file: n }); });
        if (o.inPlace) disk.delete(o.path);
        return { files: a.entries.length, dest: o.dest };
      },
      archiveCreate: async (o) => { const ent = gather(o.inputs); disk.set(o.out, Buffer.from(zipOf(ent))); tell({ id: o.id, done: 1, total: 1, file: '' }); return { files: ent.length, path: o.out, size: disk.get(o.out).length }; },
      archiveExisting: async (o) => ({ existing: o.names.filter((n) => !outside(n) && disk.has(o.dest + '/' + n)) }),
      archiveFree: async () => ({ free: 1e9 }), archiveRestore: async () => ({ left: 0 }), archiveCancel: async () => undefined,
      onArchiveProgress: (f) => { aListeners.push(f); return () => { const i = aListeners.indexOf(f); if (i >= 0) aListeners.splice(i, 1); }; },
      appIcon: async (o) => { if (!o || !('set' in o)) return icon; if (!o.set) { icon = null; return true; } if (!/^data:image\/png;base64,iVBORw0KGgo/.test(o.set)) throw new Error('not a PNG'); icon = o.set; return true; },
      onCommand: (f) => { cmdListeners.push(f); },
      setFullscreen: async (v) => { tb.fullscreen = v === 'toggle' ? !tb.fullscreen : !!v; return tb.fullscreen; },
      setZoom: () => undefined, setProgress: () => undefined,
      copyImage: async (b64) => { clip = b64; return true; },
      _fakeArc: fakeArc, _gather: gather, _icon: () => icon, _clip: () => clip, _cmd: (c) => cmdListeners.forEach((f) => f(c)),
      _disk: disk, _dirs: dirs,
    });
  }
  const doc = { querySelector: (s) => (/library-view/.test(s) ? {} : null), querySelectorAll: (s) => (/rail-item/.test(s) ? [1, 2, 3] : []) };
  for (const bad of [false, true]) {
    const sent2 = []; const kdFake = fakeKd(bad); const openLog = [{ kind: 'file', name: 'kr-open-first.txt', size: 5 }];
    const env = {
      openLog: () => openLog, home: () => {}, inReader: () => true,
      sleep: () => new Promise((ok) => setTimeout(ok, 2)), doc, now: () => Date.now(), leftOut: loadBridge({ os: 'linux' }).__KR_BRIDGE_LEFT_OUT__,
      invoke: (cmd, args) => {
        sent2.push({ cmd, args });
        if (cmd === 'kr_selftest_remove') { kdFake._disk.delete(args.p); return Promise.resolve(true); }
        if (cmd === 'kr_selftest_update') { const v = args.current === '0.62.0' ? null : { version: args.beta ? '0.63.0' : '0.62.0', url: 'https://example.invalid/v0.62.0', notes: 'notes م', asset: lib.ASSET.linux }; return Promise.resolve(v); }
        if (cmd === 'kr_selftest_winstate') return Promise.resolve({ path: '/c/window-state.json', file: { x: 1, y: 2, width: 1180, height: 820, maximized: false }, restored: { x: 1, y: 2, width: 1180, height: 820, maximized: false }, now: { width: 1180, height: 820 } });
        if (cmd === 'kr_selftest_clipboard') return Promise.resolve(args.text);
        if (cmd === 'kr_selftest_mkdir') { for (let d = args.p; /kr-(scanfolder|archive)-/.test(d); d = path.posix.dirname(d)) kdFake._dirs.add(d); return Promise.resolve(true); }
        if (cmd === 'kr_selftest_rmdir') { for (const d of [...kdFake._dirs]) if (d.startsWith(args.p)) kdFake._dirs.delete(d); for (const k of [...kdFake._disk.keys()]) if (k.startsWith(args.p + '/')) kdFake._disk.delete(k); return Promise.resolve(true); }
        // (Stage R5: the shipped 7-Zip — making a 7z with a password, a tar, a gzip of it —, the icon's files, a
        // menu command, the taskbar, the clipboard's picture.)
        if (cmd === 'kr_selftest_7z') {
          const a = args.args; if (!a.length) return Promise.resolve({ path: '/app/7zip/linux/x64/7za', own: true });
          const type = a.find((x) => x.startsWith('-t')).slice(2); const pw = (a.find((x) => /^-p./.test(x)) || '').slice(2); const rest = a.filter((x) => !x.startsWith('-') && x !== 'a');
          const ent = type === 'gzip' ? JSON.parse(kdFake._disk.get(rest[1]).toString().slice(7)).entries.map(([n, x]) => [n, Buffer.from(x, 'base64')]) : kdFake._gather(rest.slice(1));
          kdFake._disk.set(rest[0], kdFake._fakeArc(type === '7z' ? '7z' : type === 'tar' ? 'tar' : 'tar.gz', ent, pw)); return Promise.resolve({ code: 0, out: '', err: '' });
        }
        if (cmd === 'kr_selftest_icon') { const i = kdFake._icon(); return Promise.resolve({ png: i ? 100 : null, ico: i ? [[16, 16, 1], [24, 24, 1], [32, 32, 1], [48, 48, 1], [64, 64, 1], [128, 128, 1], [256, 256, 1]] : [], dir: '/c', last: { window: i ? true : 'default' }, setIcon: true }); }
        if (cmd === 'kr_selftest_command') { setTimeout(() => kdFake._cmd(args.c), 5); return Promise.resolve(true); }
        if (cmd === 'kr_progress') return Promise.resolve(true);
        if (cmd === 'kr_selftest_clipimage') { const b = Buffer.from(kdFake._clip(), 'base64'); return Promise.resolve({ width: b.readUInt32BE(16), height: b.readUInt32BE(20) }); }
        if (cmd === 'kr_selftest_browser') return Promise.resolve(kdFake._browserAct(args.o));
        // (Stage R6b: the updater's download — resumed, checked, refused —, the start's times.)
        if (cmd === 'kr_selftest_updatedl') return Promise.resolve({ size: cfg.largeSize, resumedFrom: Math.floor(cfg.largeSize / 2), ok: true, refused: 'kr-update:checksum', removedWhenRefused: true, noChecksum: 'kr-update:nochecksum', kind: '', file: null });
        if (cmd === 'kr_boot_times') return Promise.resolve({ paint: 180, ready: 420, now: 900, colourAtStart: true });
        if (cmd === 'kr_selftest_launch') { const [p, link] = args.args; const b = kdFake._disk.get(p); setTimeout(() => { openLog.push({ kind: 'file', name: path.posix.basename(p), size: b.length }, { kind: 'url', url: link }); }, 5); return Promise.resolve({ code: 0, killed: false, ms: 300, singleInstance: true }); }
        return Promise.resolve();
      },
    };
    const res = JSON.parse(JSON.stringify(await lib.run(kdFake, loadBridge({ os: 'linux' }).__KR_BRIDGE_STUBS__, { ...cfg, openFirst: 'kr-open-first.txt', openFirstSize: 5, openDir: '/runner/temp', noWm: !bad }, env)));
    assert.equal(sent2[sent2.length - 1].cmd, 'kr_selftest_done');
    const failed = res.filter((x) => x.required && !x.ok).map((x) => `${x.name}: ${x.detail}`);
    if (!bad) assert.deepEqual(failed, [], 'self-test against a good fake');
    else assert.deepEqual(res.filter((x) => x.required && !x.ok).map((x) => x.name), ['http text + headers']);
    assert.equal(lib.verdict(res), bad ? 1 : 0);
    assert.ok(res.some((x) => x.name === 'scanDevice' && x.ok) && res.some((x) => x.name === 'stubs answer as documented' && x.ok));
    for (const n of ['open with: the file given at start reaches the page', 'scanFolder: a picked folder walked by path, its file read by path', 'second launch: hands its file and link over, and ends']) assert.ok(res.some((x) => x.name === n && x.ok), n + ': ' + JSON.stringify(res.find((x) => x.name === n)));
    // (Stage R4's rows, required on Windows only, all pass against a good fake.)
    const r4 = res.filter((x) => /in-app browser|browserFetch|browserReset|browserForget|the site's page|a link that opens|a download a site|a check window|until:|keeps its check|as a browser|no browser window|own requests carry/.test(x.name));
    assert.equal(r4.length, 14, 'R4 rows: ' + r4.map((x) => x.name).join(' | '));
    for (const x of r4) assert.ok(x.ok, `${x.name}: ${x.detail}`);
    const tbRow = res.find((x) => /^title bar/.test(x.name)); assert.ok(tbRow.ok && (bad ? /toggled/ : /^skipped: no window manager/).test(tbRow.detail), 'title bar row: ' + tbRow.detail);
    assert.equal(kdFake._dirs.size, 0, 'the self-test left folders behind');
    assert.ok(sent2.some((c) => c.cmd === 'kr_selftest_progress'));
    assert.equal(kdFake._disk.size, 0, 'the self-test left files behind');
  }
  console.log(`tauribridge (node): ok — ${fns.length} functions + platform; ${ported.length} ported, ${Object.keys(stubs).length} stubs, ${Object.keys(leftOut).length} left out; ${registered.length} commands`);
  return { ported, stubs: Object.keys(stubs) };
}

// --- in Chromium: the built app with the bridge and a fake Tauri IPC.
const DIST = path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.epub': 'application/epub+zip' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });

async function pagePart(ported) {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error('no dist/: run node scripts/build.mjs first');
  const { chromium } = require('playwright');
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  try {
    const ctx = await br.newContext({ viewport: { width: 1280, height: 860 } }); const p = await ctx.newPage(); p.setDefaultTimeout(15000);
    p.on('pageerror', (e) => errors.push(e.message));
    // (What main.rs puts first: the fake IPC stands for Tauri's own, then the boot line and the bridge.)
    await p.addInitScript(() => {
      try { localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kr.update.lastCheck', String(Date.now())); } catch (e) { /* first load */ }
      window.__calls = [];
      const replies = {
        kr_read_file: (a) => (a.p === '/x/Opened From Outside.txt' ? new TextEncoder().encode('Opened from outside, a line of text.\n') : new Uint8Array([1, 2, 3])), kr_file_size: () => 3, kr_folder_read: () => 'text', kr_folder_write: () => true, kr_write_binary: () => true,
        kr_scan_device: () => ({ root: '/home/u', files: [], truncated: false }), kr_folder_pick: () => '/picked', kr_archive_pick_dir: () => '/picked', kr_archive_pick_file: () => ['/a.zip'],
        kr_default_apps: () => null, kr_scan_folder: (a) => (a.p === '/picked' ? { root: '/picked', files: [{ path: '/picked/sub/Linked Book.epub', name: 'Linked Book.epub', size: 1234 }], truncated: false } : { root: a.p, files: [], truncated: false }),
        // (What the shell keeps of files and links handed to the app: nothing at first; the test puts some in later.)
        kr_download: (a) => '/data/downloads/' + a.name, kr_delete_download: () => true, kr_trash_file: () => ({ ok: true, gone: false }), kr_set_doh: (a) => ({ provider: a.provider || 'off' }), kr_notify: () => true, kr_download_cancel: () => false,
        kr_open_take: (a) => { const l = window.__openQueue[a.kind] || []; window.__openQueue[a.kind] = []; return l; }, kr_title_bar: (a) => ({ platform: 'linux', height: 32, own: true, wanted: true, controls: 'own', maximized: !!(a.o && a.o.act === 'maximize'), fullscreen: false, focused: true }), kr_http: (a) => ({ status: 200, url: a.o.url, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: btoa('ok') }),
        // (Stage R4: the in-app browser.)
        kr_open_webview: () => ({ passed: true, blocked: false, title: 'T' }), kr_browser_fetch: (a) => ({ status: 200, url: a.o.url, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: btoa('in the browser'), via: 'browser' }),
        kr_browser_reset: () => true, kr_browser_forget: (a) => ({ cleared: a.all ? 3 : 1 }),
        // (Stage R5.)
        kr_archive_list: () => ({ format: 'zip', entries: [{ path: 'a.txt', size: 3, dir: false }], total: 3, encrypted: false, inPlaceOk: true, resumable: false, largest: 3, free: 1e9 }), kr_archive_extract: (a) => ({ files: 1, dest: a.o.dest }),
        kr_archive_cancel: () => null, kr_archive_create: (a) => ({ files: 1, path: a.o.out, size: 9 }), kr_archive_test: () => ({ ok: true, files: 1, bad: [] }), kr_archive_restore: () => ({ left: 0 }),
        kr_archive_free: () => ({ free: 1e9 }), kr_archive_existing: () => ({ existing: [] }),
        kr_app_icon: (a) => ('set' in (a.o || {}) ? true : window.__icon || null), kr_fullscreen: (a) => a.v === 'toggle', kr_immersive: () => true, kr_set_zoom: () => true, kr_progress: () => true, kr_copy_image: () => true,
        kr_menu: () => false, kr_print_file: () => true, kr_save_files: () => ({ items: [], newDirs: [] }),
        // (Stage R6b: the updater, the start's marks.)
        kr_install_update: () => 'installing', kr_update_download: () => 'none', kr_update_install: () => false, kr_boot_mark: () => ({}),
      };
      window.__openQueue = { file: [], url: [] }; window.__listeners = [];
      window.__TAURI__ = {
        core: { invoke: (cmd, args) => { window.__calls.push({ cmd, args: JSON.parse(JSON.stringify(args || {})) }); return replies[cmd] ? Promise.resolve(replies[cmd](args)) : Promise.reject('unknown command ' + cmd); } },
        // (Tauri's event API: the shell's kr:openPending, sent by the test below.)
        event: { listen: (n, f) => { window.__listeners.push([n, f]); return Promise.resolve(() => {}); } },
      };
    });
    // (This fake answers kr_set_zoom true and nothing zooms: on Linux the bridge would then take the page's CSS zoom —
    // nodePart checks that —; here the web view's zoom is trusted, so each setZoom is sent.)
    await p.addInitScript({ content: `try { sessionStorage.setItem('kr.zoom.native', '1'); } catch (e) { /* none */ }\nwindow.__KR_BOOT__ = ${JSON.stringify({ os: 'linux', arch: 'x64' })};\n${BRIDGE}` });
    await p.goto(base + '#/');
    await p.waitForSelector('.library-view');
    await p.waitForSelector('.nav-rail .rail-item');
    const shape = await p.evaluate(() => ({ leftOut: Object.keys(window.__KR_BRIDGE_LEFT_OUT__).length, fns: Object.keys(window.kurokawaDesktop).filter((k) => typeof window.kurokawaDesktop[k] === 'function').length, platform: window.kurokawaDesktop.platform, frameless: document.documentElement.classList.contains('frameless'), bar: !!document.querySelector('.win-titlebar') }));
    assert.equal(shape.fns, 48 - shape.leftOut + 5, 'functions in the page (and the extras scanFolder, cancelDownload, menuText, saveFiles, printFile)'); assert.equal(shape.leftOut, 1, 'left out'); assert.equal(shape.platform, 'linux');
    // (Stage R5: the library's Archives button — there now that the archives are.)
    assert.ok(await p.evaluate(() => { const b = [...document.querySelectorAll('.library-tools button, .library-view button')].find((x) => /Archives/.test(x.getAttribute('aria-label') || x.title || x.textContent)); return !!b && !b.hidden; }), 'the Archives button');
    const own = await p.evaluate(() => ({ winbar: document.documentElement.classList.contains('winbar'), bar: !!document.querySelector('.kr-winbar'), buttons: document.querySelectorAll('.kr-winbar .wb-btn').length }));
    assert.ok(!shape.frameless && !shape.bar, 'Electron\'s title bar (ui/titlebar.ts) in the Tauri shell');
    assert.ok(own.winbar && own.bar && own.buttons === 3, 'the Tauri shell\'s own title bar (ui/winbar.ts): ' + JSON.stringify(own));
    const startup = await p.evaluate(() => window.__calls.map((c) => c.cmd));
    assert.ok(startup.every((c) => /^kr_/.test(c)), 'startup calls ' + startup);
    // (The page takes what the shell kept at its start — onOpenFile and onOpenUrl, as main.cjs's kr:ready —, and
    // listens for more.)
    const took = await p.evaluate(() => ({ kinds: window.__calls.filter((c) => c.cmd === 'kr_open_take').map((c) => c.args.kind).sort(), listens: window.__listeners.map((l) => l[0]) }));
    assert.deepEqual(took.kinds, ['file', 'url'], 'the page took the kept files and links at start'); assert.deepEqual(took.listens.filter((n) => n === 'kr:openPending').length, 2);

    // A book: imported from the samples, opened in the reader.
    await p.setInputFiles('input[type=file]', path.join(DIST, 'samples', 'maqamat-al-hariri.epub'));
    await p.waitForSelector('.book-card:not(.folder-card)', { timeout: 30000 });
    // (On a computer the card opens the book's page; «Read» opens the reader — as tests/pcread.cjs does. The first
    // card is «On this device»: the whole-computer scan, there since scanDevice is.)
    assert.ok(await p.$('.book-card.device-card'), 'the «On this device» card (scanDevice) is missing');
    await p.click('.book-card:not(.folder-card)'); await p.waitForSelector('.book-read'); await p.click('.book-read');
    await p.waitForSelector('.reader-flow .kr-content, .reader-flow p', { timeout: 30000 });
    // Settings.
    await p.goto(base + '#/settings'); await p.waitForSelector('.settings-body', { timeout: 15000 }); await p.waitForTimeout(500);
    let n0 = 0;

    // Each ported function from the page: the command and the arguments the bridge sends.
    const got = await p.evaluate(async () => {
      const kd = window.kurokawaDesktop; const out = {};
      const runs = {
        readFile: async () => [...new Uint8Array(await kd.readFile('/x/a.epub'))], fileSize: () => kd.fileSize('/x/a.epub'), readTextFile: () => kd.readTextFile('/x/s.json'),
        writeTextFile: () => kd.writeTextFile('/x/s.json', 'نص'), writeBinary: () => kd.writeBinary('/x/b.bin', 'AAEC', true), scanDevice: () => kd.scanDevice(['epub']),
        pickFolder: () => kd.pickFolder(), archivePickDir: () => kd.archivePickDir(), archivePickFile: () => kd.archivePickFile({ multiple: true }), openDefaultApps: () => kd.openDefaultApps(),
        http: async () => (await kd.http({ url: 'https://example.org/', headers: { 'accept-encoding': 'br' } })).body, isPortable: () => kd.isPortable(),
        titleBar: async () => (await kd.titleBar({ act: 'maximize' })).maximized, onTitleBarState: () => { const off = kd.onTitleBarState(() => {}); off(); return typeof off; },
        onOpenFile: async () => { window.__openQueue.file = [{ name: 'x.epub', path: '/x/a.epub' }]; let got = null; kd.onOpenFile((f) => { got = { name: f.name, bytes: [...new Uint8Array(f.data)] }; }); for (let i = 0; i < 50 && !got; i++) await new Promise((r) => setTimeout(r, 10)); return got; },
        onOpenUrl: async () => { window.__openQueue.url = ['kurokawareader://x']; let got = null; kd.onOpenUrl((u) => { got = u; }); for (let i = 0; i < 50 && !got; i++) await new Promise((r) => setTimeout(r, 10)); return got; },
        download: () => kd.download('https://example.org/b.epub', 'b.epub', 'd1'), deleteDownload: () => kd.deleteDownload('/data/downloads/b.epub'), trashFile: () => kd.trashFile('/x/linked.epub'), setDoh: () => kd.setDoh('quad9'), notify: () => kd.notify({ title: 'T', body: 'B', hash: '/' }),
        onDownloadProgress: () => { let n = 0; kd.onDownloadProgress(() => { n++; }); window.__listeners.filter((l) => l[0] === 'kr:download-progress').forEach((l) => l[1]({ payload: { id: '', pct: 1 } })); return n; },
        addDownloadListener: () => { let n = 0; const off = kd.addDownloadListener(() => { n++; }); window.__listeners.filter((l) => l[0] === 'kr:download-progress').forEach((l) => l[1]({ payload: { id: 'x', pct: 1 } })); off(); return n; },
        openWebView: () => kd.openWebView({ url: 'https://example.org/', hidden: true }), browserFetch: async () => (await kd.browserFetch({ url: 'https://example.org/p' })).body,
        browserReset: () => kd.browserReset('https://example.org/'), browserForget: () => kd.browserForget('https://example.org/', true),
        archiveList: () => kd.archiveList({ path: '/x/a.zip' }), archiveExtract: () => kd.archiveExtract({ id: 'j', path: '/x/a.zip', dest: '/x/o' }), archiveCancel: () => kd.archiveCancel('j'),
        archiveCreate: () => kd.archiveCreate({ id: 'k', out: '/x/b.zip', inputs: ['/x/a.txt'] }), archiveTest: () => kd.archiveTest({ id: 't', path: '/x/a.zip' }), archiveRestore: () => kd.archiveRestore({ path: '/x/a.zip' }),
        archiveFree: () => kd.archiveFree({ dir: '/x' }), archiveExisting: () => kd.archiveExisting({ dest: '/x', names: ['a'] }),
        onArchiveProgress: () => { let n = 0; const off = kd.onArchiveProgress(() => { n++; }); window.__listeners.filter((l) => l[0] === 'kr:archive-progress').forEach((l) => l[1]({ payload: { id: 'j', done: 1, total: 1, file: '' } })); off(); return n; },
        appIcon: () => kd.appIcon(), setFullscreen: () => kd.setFullscreen('toggle'), setImmersive: () => kd.setImmersive(true), copyImage: () => kd.copyImage('iVBORw0KGgoAAAANSUhEUg=='),
        setZoom: async () => { kd.setZoom(1.25); await new Promise((r) => setTimeout(r, 50)); return document.documentElement.style.zoom; },
        setProgress: () => kd.setProgress(0.5),
        installUpdate: () => kd.installUpdate('https://x/KurokawaReader-1.0.0-linux-x64.appimage', { beta: false, size: 9, digest: 'sha256:' + 'a'.repeat(64) }), downloadUpdate: () => kd.downloadUpdate({ beta: false }), installDownloadedUpdate: () => kd.installDownloadedUpdate(),
        onUpdateProgress: () => { let n = 0; kd.onUpdateProgress(() => { n++; }); window.__listeners.filter((l) => l[0] === 'kr:update-progress').forEach((l) => l[1]({ payload: { pct: 5, got: 1, total: 20, speed: 1 } })); return n; },
        onCommand: () => { const got = []; kd.onCommand((c) => got.push(c)); window.__listeners.filter((l) => l[0] === 'kr:command').forEach((l) => l[1]({ payload: 'search' })); return got.slice(-1); },
      };
      for (const [k, f] of Object.entries(runs)) { const n = window.__calls.length; const r = await f(); out[k] = { r, calls: window.__calls.slice(n) }; }
      return out;
    });
    assert.deepEqual(Object.keys(got).sort(), [...ported].sort(), 'page checks ≠ ported functions');
    const want = {
      readFile: ['kr_read_file', { p: '/x/a.epub' }, [1, 2, 3]], fileSize: ['kr_file_size', { p: '/x/a.epub' }, 3], readTextFile: ['kr_folder_read', { p: '/x/s.json' }, 'text'],
      writeTextFile: ['kr_folder_write', { p: '/x/s.json', text: 'نص' }, true], writeBinary: ['kr_write_binary', { p: '/x/b.bin', b64: 'AAEC', append: true }, true],
      scanDevice: ['kr_scan_device', { exts: ['epub'] }, { root: '/home/u', files: [], truncated: false }], pickFolder: ['kr_folder_pick', {}, '/picked'], archivePickDir: ['kr_archive_pick_dir', {}, '/picked'],
      archivePickFile: ['kr_archive_pick_file', { o: { multiple: true } }, ['/a.zip']], openDefaultApps: ['kr_default_apps', {}, null],
      http: ['kr_http', { o: { url: 'https://example.org/', method: 'GET', headers: {}, binary: true } }, 'ok'],
      titleBar: ['kr_title_bar', { o: { act: 'maximize' } }, true],
      download: ['kr_download', { url: 'https://example.org/b.epub', name: 'b.epub', id: 'd1' }, '/data/downloads/b.epub'], deleteDownload: ['kr_delete_download', { p: '/data/downloads/b.epub' }, true], trashFile: ['kr_trash_file', { p: '/x/linked.epub' }, { ok: true, gone: false }],
      setDoh: ['kr_set_doh', { provider: 'quad9', test: null }, { provider: 'quad9' }], notify: ['kr_notify', { o: { title: 'T', body: 'B', hash: '/' } }, true],
      openWebView: ['kr_open_webview', { o: { url: 'https://example.org/', hidden: true } }, { passed: true, blocked: false, title: 'T' }],
      browserFetch: ['kr_browser_fetch', { o: { url: 'https://example.org/p' } }, 'in the browser'],
      browserReset: ['kr_browser_reset', { url: 'https://example.org/' }, true], browserForget: ['kr_browser_forget', { url: 'https://example.org/', all: true }, { cleared: 3 }],
      archiveList: ['kr_archive_list', { o: { path: '/x/a.zip' } }, { format: 'zip', entries: [{ path: 'a.txt', size: 3, dir: false }], total: 3, encrypted: false, inPlaceOk: true, resumable: false, largest: 3, free: 1e9 }],
      archiveExtract: ['kr_archive_extract', { o: { id: 'j', path: '/x/a.zip', dest: '/x/o' } }, { files: 1, dest: '/x/o' }], archiveCancel: ['kr_archive_cancel', { id: 'j' }, null],
      archiveCreate: ['kr_archive_create', { o: { id: 'k', out: '/x/b.zip', inputs: ['/x/a.txt'] } }, { files: 1, path: '/x/b.zip', size: 9 }], archiveTest: ['kr_archive_test', { o: { id: 't', path: '/x/a.zip' } }, { ok: true, files: 1, bad: [] }],
      archiveRestore: ['kr_archive_restore', { o: { path: '/x/a.zip' } }, { left: 0 }], archiveFree: ['kr_archive_free', { o: { dir: '/x' } }, { free: 1e9 }], archiveExisting: ['kr_archive_existing', { o: { dest: '/x', names: ['a'] } }, { existing: [] }],
      appIcon: ['kr_app_icon', { o: {} }, null], setFullscreen: ['kr_fullscreen', { v: 'toggle' }, true], setImmersive: ['kr_immersive', { on: true }, true], copyImage: ['kr_copy_image', { b64: 'iVBORw0KGgoAAAANSUhEUg==' }, true],
      setZoom: ['kr_set_zoom', { f: 1.25 }, ''], setProgress: ['kr_progress', { p: 0.5 }, undefined],
      installUpdate: ['kr_install_update', { url: 'https://x/KurokawaReader-1.0.0-linux-x64.appimage', o: { beta: false, size: 9, digest: 'sha256:' + 'a'.repeat(64) } }, 'installing'],
      downloadUpdate: ['kr_update_download', { o: { beta: false } }, 'none'], installDownloadedUpdate: ['kr_update_install', {}, false],
    };
    // (onOpenFile / onOpenUrl: a take of their kind — and, for a file, its bytes read by path.)
    assert.deepEqual(got.onOpenFile.calls.map((c) => [c.cmd, c.args]), [['kr_open_take', { kind: 'file' }], ['kr_read_file', { p: '/x/a.epub' }]]);
    assert.deepEqual(got.onOpenFile.r, { name: 'x.epub', bytes: [1, 2, 3] });
    assert.deepEqual(got.onOpenUrl.calls.map((c) => [c.cmd, c.args]), [['kr_open_take', { kind: 'url' }]]);
    assert.equal(got.onOpenUrl.r, 'kurokawareader://x');
    for (const [k, [cmd, args, r]] of Object.entries(want)) {
      assert.equal(got[k].calls.length, 1, `${k}: one call`);
      assert.equal(got[k].calls[0].cmd, cmd, `${k}: command`);
      assert.deepEqual(got[k].calls[0].args, args, `${k}: arguments`);
      assert.deepEqual(got[k].r, r, `${k}: answer`);
    }
    assert.equal(got.isPortable.r, false); assert.equal(got.isPortable.calls.length, 0);
    assert.equal(got.onTitleBarState.r, 'function'); assert.equal(got.onTitleBarState.calls.length, 0);
    for (const k of ['onDownloadProgress', 'addDownloadListener', 'onArchiveProgress', 'onUpdateProgress']) { assert.equal(got[k].r, 1, `${k}: heard the event`); assert.equal(got[k].calls.length, 0, `${k}: no command`); }
    assert.deepEqual(got.onCommand.r, ['search']); assert.equal(got.onCommand.calls.length, 0);
    // (Stage R3: Settings shows the DNS-over-HTTPS choice here, with this shell's hint — since R4 saying that the
    // in-app browser keeps the system's DNS.)
    await p.goto(base + '#/settings'); await p.waitForSelector('.settings-body');
    const dohHint = await p.evaluate(async () => { for (let i = 0; i < 50; i++) { const h = [...document.querySelectorAll('.settings-body .hint')].map((x) => x.textContent).find((x) => /app’s own requests/.test(x)); if (h) return h; await new Promise((r) => setTimeout(r, 100)); } return null; });
    assert.ok(dohHint, 'the DNS-over-HTTPS section (with the Tauri hint) is not in Settings');
    assert.match(dohHint, /in-app browser/, 'the hint names the in-app browser: ' + dohHint);
    // (Stage R5: Appearance's «The app's icon» row is there, with what Linux lets this build change.)
    const iconRow = await p.evaluate(async () => { for (let i = 0; i < 50; i++) { const r = document.querySelector('.settings-body .app-icon-row'); if (r) return r.textContent; await new Promise((ok) => setTimeout(ok, 100)); } return null; });
    assert.ok(iconRow && /desktop entry|its entry in the menus/.test(iconRow), 'the app icon row with the Linux hint: ' + iconRow);
    // (Stage R4: the in-app browser's card — «Open the browser» opens it as a browser, with the bar's words; «Forget
    // all sites' sign-ins» forgets every site — and no «this platform opens sites in your own browser».)
    const card = await p.evaluate(() => { const b = [...document.querySelectorAll('.settings-body button')]; return { open: b.some((x) => /Open the browser/.test(x.textContent)), forget: b.some((x) => /Forget all sites/.test(x.textContent)), none: /opens sites in your own browser/.test(document.querySelector('.settings-body').textContent) }; });
    assert.deepEqual(card, { open: true, forget: true, none: false }, 'the in-app browser card');
    n0 = await p.evaluate(() => window.__calls.length);
    // (The cards fold: the buttons pressed as a tap would, folded or not.)
    const press = (re) => p.evaluate((src) => { const b = [...document.querySelectorAll('.settings-body button')].find((x) => new RegExp(src).test(x.textContent)); b.click(); }, re);
    await press('Open the browser'); await p.waitForTimeout(300);
    const opened = await p.evaluate((n) => window.__calls.slice(n).filter((c) => c.cmd === 'kr_open_webview'), n0);
    assert.equal(opened.length, 1); assert.equal(opened[0].args.o.browse, true); assert.equal(opened[0].args.o.stay, true); assert.equal(opened[0].args.o.back, 'Back'); assert.equal(opened[0].args.o.placeholder.length > 0, true);
    await press('Forget all sites'); await p.waitForTimeout(300);
    const forgot = await p.evaluate(() => window.__calls.filter((c) => c.cmd === 'kr_browser_forget').pop());
    assert.deepEqual(forgot.args, { url: 'https://example.com/', all: true });
    // scanFolder (the extra): kr_scan_folder { p, exts }.
    const sf = await p.evaluate(async () => { const n = window.__calls.length; const r = await window.kurokawaDesktop.scanFolder('/books', ['epub']); return { r, calls: window.__calls.slice(n) }; });
    assert.deepEqual(sf, { r: { root: '/books', files: [], truncated: false }, calls: [{ cmd: 'kr_scan_folder', args: { p: '/books', exts: ['epub'] } }] });

    // The scan sheet's «Choose folder» (src/ui/scan.ts): the folder dialog (kr_folder_pick), then the shell's walk of
    // it by path (kr_scan_folder) — its books listed, to be linked where they are —, not the web view's picker.
    await p.goto(base + '#/'); await p.waitForSelector('.library-view');
    await p.click('.book-card.device-card'); await p.waitForSelector('.sheet .btn:has-text("Choose folder")');
    await p.waitForTimeout(400);
    n0 = await p.evaluate(() => window.__calls.length);
    await p.click('.sheet .btn:has-text("Choose folder")');
    await p.waitForSelector('.scan-row:not(.head) .name:has-text("Linked Book.epub")', { timeout: 10000 });
    const pickCalls = await p.evaluate((n) => window.__calls.slice(n).map((c) => [c.cmd, c.args]), n0);
    assert.deepEqual(pickCalls.slice(0, 2), [['kr_folder_pick', {}], ['kr_scan_folder', { p: '/picked', exts: pickCalls[1][1].exts }]], 'Choose folder: ' + JSON.stringify(pickCalls));
    assert.ok(pickCalls[1][1].exts.includes('epub') && pickCalls[1][1].exts.includes('pdf'));
    assert.match(await p.textContent('.sheet .scan-status, .sheet .hint, .sheet') , /picked/);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);

    // A file handed to the running app (a second launch, «Open with»): the shell keeps it and sends kr:openPending;
    // the page takes it, reads it by path, imports it into the library and opens it in the reader — main.cjs's
    // kr:open-file path, through the page's own onOpenFile (src/native.ts).
    await p.goto(base + '#/'); await p.waitForSelector('.library-view');
    await p.evaluate(() => { window.__openQueue.file = [{ name: 'Opened From Outside.txt', path: '/x/Opened From Outside.txt' }]; window.__listeners.filter((l) => l[0] === 'kr:openPending').forEach((l) => l[1]({ event: 'kr:openPending', payload: {} })); });
    await p.waitForFunction(() => /^#\/read\//.test(location.hash), null, { timeout: 15000 });
    await p.waitForSelector('.reader-flow', { timeout: 15000 });
    // (Book formatting, on by default since 0.61.2, may join words with no-break spaces and break them with soft
    // hyphens: read as plain spaces, without them.)
    const inReader = await p.evaluate(() => document.querySelector('.reader-flow').textContent.replace(/[\u00a0\u202f]/g, ' ').replace(/\u00ad/g, ''));
    assert.match(inReader, /Opened from outside, a line of text/, 'the file opened in the reader');
    assert.deepEqual(errors, [], 'page errors');
    await ctx.close();
    console.log('tauribridge (page): ok — library, a book in the reader, settings; ' + (Object.keys(want).length + 2) + ' ported calls and scanFolder checked from the page; a file handed over opened in the reader');
  } finally { await br.close(); web.close(); }
}

(async () => {
  const { ported } = await nodePart();
  if (process.argv.includes('--node-only')) return;
  await pagePart(ported);
})().catch((e) => { console.error(e); process.exit(1); });
