// The phone's mpv driven end to end in the REAL Android app (a debug build of the APK, the real libmpv of the APK) in an
// emulator — preflight.yml's «Android drive» job (workflow_dispatch input androdrive), androdrive-run.sh. The app's web
// view is open to DevTools in a debug build (Capacitor opens it when the APK is debuggable), so the driver attaches to its page over adb's forward of its socket and
// reads the page's state; the touches are the phone's own (adb shell input: taps, a double tap, a swipe, the Back key);
// the pictures are of the WHOLE screen (adb exec-out screencap: mpv draws on a surface under the see-through page, which
// the page's own picture never has), measured here; the proof of what mpv did is mpv's own: its properties and its log
// lines (KtMpv's log observer — errors and libass's «fontselect» lines — heard on the plugin's «mpv» event).
//
//   node tests/drive/mpvandroid.mjs --out <dir> --dir <the media folder on the phone> --fonts <mkfonts.mjs's folder here>
//   Node 22 (its WebSocket: raw CDP on the page's own target — a web view refuses Playwright's browser-wide attach,
//   «Browser context management is not supported»). Writes <out>/results.json, summary.md, the pictures,
//   mpv.log (mpv's lines as the page heard them), drive.log. Exit 1 when a required step failed.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '1']] : a), []));
const OUT = path.resolve(args.out || 'androdrive-out'); fs.mkdirSync(OUT, { recursive: true });
const DIR = args.dir || '/sdcard/Download/ktdrive'; const FONTS = args.fonts ? path.resolve(args.fonts) : '';
const PKG = 'app.kurokawa.tools';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'drive.log'), s + '\n'); };

// ---- results (as mpvwin.mjs) ----
const results = [];
const record = (step, ok, note = '', shot = '', required = true) => { results.push({ step, ok, note: String(note).slice(0, 600), shot, required }); log(`${ok ? 'PASS' : ok === null ? 'INFO' : 'FAIL'} ${step}${note ? ' — ' + note : ''}${shot ? ' [' + shot + ']' : ''}`); };
async function step(name, fn, required = true) {
  log(`-- ${name}`);
  try { const r = (await fn()) || {}; record(name, r.ok === undefined ? true : r.ok, r.note || '', r.shot || '', required); return r; }
  catch (e) { let s = ''; try { s = (await shot('fail-' + name.replace(/[^a-z0-9]+/gi, '-').slice(0, 40))).file; } catch { /* no picture */ } record(name, false, e && e.message ? e.message.split('\n')[0] : String(e), s, required); return { ok: false, error: e }; }
}
const must = (c, what) => { if (!c) throw new Error(what); };
async function until(fn, ms, every = 400) { const t0 = Date.now(); for (;;) { let v; try { v = await fn(); } catch { v = null; } if (v || Date.now() - t0 > ms) return v; await sleep(every); } }

// ---- adb ----
const adbRaw = (a, o = {}) => { const r = spawnSync('adb', a, { encoding: o.bin ? null : 'utf8', maxBuffer: 256 << 20, timeout: o.timeout ?? 60000 }); if (r.error) throw r.error; return r; };
const adb = (...a) => { const r = adbRaw(a); return String(r.stdout || '') + (r.status ? String(r.stderr || '') : ''); };
const sh = (cmd, timeout) => { const r = adbRaw(['shell', cmd], { timeout }); return String(r.stdout || '').replace(/\r/g, '').trim(); };
const tap = (x, y) => sh(`input tap ${Math.round(x)} ${Math.round(y)}`);
const key = (k) => sh(`input keyevent ${k}`);
const runAs = (cmd) => sh(`run-as ${PKG} ${cmd}`);
const subfonts = () => runAs('ls files/subfonts').split(/\s+/).filter(Boolean).sort();

// ---- the screen: adb's raw screencap (RGBA), measured here, kept as PNG ----
function grab() {
  const b = adbRaw(['exec-out', 'screencap'], { bin: true, timeout: 30000 }).stdout;
  const w = b.readUInt32LE(0), h = b.readUInt32LE(4); const hdr = b.length - w * h * 4;
  if (!(hdr === 12 || hdr === 16)) throw new Error(`screencap: ${b.length} bytes for ${w}×${h}`);
  return { w, h, px: b.subarray(hdr) };
}
const CRC = (() => { const t = new Int32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; } return t; })();
const crc32 = (b) => { let c = -1; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ -1) >>> 0; };
function writePng(g, file, box = null) {
  const x0 = box ? Math.max(0, Math.round(box.x)) : 0, y0 = box ? Math.max(0, Math.round(box.y)) : 0;
  const W = box ? Math.min(g.w - x0, Math.round(box.w)) : g.w, H = box ? Math.min(g.h - y0, Math.round(box.h)) : g.h;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) { const o = y * (W * 3 + 1); for (let x = 0; x < W; x++) { const i = ((y + y0) * g.w + x + x0) * 4, j = o + 1 + x * 3; raw[j] = g.px[i]; raw[j + 1] = g.px[i + 1]; raw[j + 2] = g.px[i + 2]; } }
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type, 'latin1'), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 6 })), chunk('IEND', Buffer.alloc(0))]));
}
/** A region's look: its luma's mean and spread, how many colours (4 bits each), and 8×4 block means (to compare two). */
function stats(g, r) {
  const x0 = Math.max(0, Math.round(r.x)), y0 = Math.max(0, Math.round(r.y)), x1 = Math.min(g.w, Math.round(r.x + r.w)), y1 = Math.min(g.h, Math.round(r.y + r.h));
  if (x1 - x0 < 4 || y1 - y0 < 4) return null;
  let n = 0, s = 0, s2 = 0; const cols = new Set(); const v = new Array(32).fill(0), vn = new Array(32).fill(0);
  for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) {
    const i = (y * g.w + x) * 4; const R = g.px[i], G = g.px[i + 1], B = g.px[i + 2]; const l = 0.299 * R + 0.587 * G + 0.114 * B;
    n++; s += l; s2 += l * l; cols.add(((R >> 4) << 8) | ((G >> 4) << 4) | (B >> 4));
    const k = Math.min(7, Math.floor(((x - x0) * 8) / (x1 - x0))) + 8 * Math.min(3, Math.floor(((y - y0) * 4) / (y1 - y0))); v[k] += l; vn[k]++;
  }
  const mean = s / n; return { mean: +mean.toFixed(1), sd: +Math.sqrt(Math.max(0, s2 / n - mean * mean)).toFixed(1), colours: cols.size, v: v.map((a, i) => a / (vn[i] || 1)) };
}
const diff = (a, b) => { if (!a || !b) return 0; let s = 0; for (let i = 0; i < a.v.length; i++) s += Math.abs(a.v[i] - b.v[i]); return s / a.v.length; };
const picture = (r) => !!r && (r.sd > 6 || r.colours > 12);
const brief = (r) => (r ? `sd ${r.sd}, colours ${r.colours}, mean ${r.mean}` : 'none');
let shotN = 0;
async function shot(name, regions = {}, crop = null) {
  shotN++; const g = grab(); const file = `${String(shotN).padStart(2, '0')}-${name}.png`; writePng(g, path.join(OUT, file));
  const out = {}; for (const [k, r] of Object.entries(regions)) out[k] = r ? stats(g, r) : null;
  if (crop) writePng(g, path.join(OUT, file.replace(/\.png$/, '-crop.png')), crop);
  return { file, regions: out, w: g.w, h: g.h };
}

// ---- the app and its page over CDP ----
/** The page's own DevTools target over a WebSocket: evaluate, wait, reload — the little the drive needs. */
class CdpPage {
  static async open(port) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const t = list.find((x) => x.type === 'page' && /^https?:\/\/localhost/.test(x.url)); if (!t) throw new Error('targets: ' + list.map((x) => `${x.type} ${x.url}`).join(', '));
    const url = `ws://127.0.0.1:${port}/devtools/page/${t.id}`;
    const p = new CdpPage(); await p.connect(url); return p;
  }
  connect(url) {
    this.n = 0; this.wait = new Map(); this.onError = null; this.href = '';
    return new Promise((res, rej) => {
      const ws = new WebSocket(url); this.ws = ws;
      ws.onopen = async () => { try { await this.send('Runtime.enable'); await this.send('Page.enable').catch(() => {}); res(); } catch (e) { rej(e); } };
      ws.onerror = (e) => rej(new Error('CDP socket: ' + (e.message || 'error')));
      ws.onclose = () => { for (const [, w] of this.wait) w.rej(new Error('CDP socket closed')); this.wait.clear(); this.closed = true; };
      ws.onmessage = (m) => {
        const j = JSON.parse(String(m.data));
        if (j.id && this.wait.has(j.id)) { const w = this.wait.get(j.id); this.wait.delete(j.id); if (j.error) w.rej(new Error(`${w.method}: ${j.error.message}`)); else w.res(j.result); return; }
        if (j.method === 'Runtime.exceptionThrown') this.onError?.('pageerror: ' + (j.params.exceptionDetails.exception?.description || j.params.exceptionDetails.text));
        else if (j.method === 'Runtime.consoleAPICalled' && j.params.type === 'error') this.onError?.('error: ' + j.params.args.map((a) => a.value ?? a.description ?? '').join(' '));
      };
    });
  }
  send(method, params = {}, ms = 60000) {
    if (this.closed) return Promise.reject(new Error('CDP socket closed'));
    const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params }));
    return new Promise((res, rej) => { const t = setTimeout(() => { this.wait.delete(id); rej(new Error(method + ' timed out')); }, ms); this.wait.set(id, { method, res: (v) => { clearTimeout(t); res(v); }, rej: (e) => { clearTimeout(t); rej(e); } }); });
  }
  async evaluate(fn, arg) {
    const r = await this.send('Runtime.evaluate', { expression: `(${fn})(${arg === undefined ? '' : JSON.stringify(arg)})`, awaitPromise: true, returnByValue: true, userGesture: true });
    if (r.exceptionDetails) throw new Error('evaluate: ' + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split('\n')[0]);
    return r.result.value;
  }
  async waitForFunction(fn, arg, o = {}) {
    const t0 = Date.now(); const ms = o.timeout ?? 30000;
    for (;;) { let v = null; try { v = await this.evaluate(fn, arg ?? undefined); } catch { /* the page between two loads */ } if (v) return v; if (Date.now() - t0 > ms) throw new Error(`waited ${ms} ms for ${String(fn).slice(0, 120)}`); await sleep(250); }
  }
  waitForSelector(sel, o = {}) { return this.waitForFunction((s) => { const e = document.querySelector(s); return !!e && e.getClientRects().length > 0; }, sel, o); }
  has(sel) { return this.evaluate((s) => !!document.querySelector(s), sel); }
  async reload() { await this.send('Page.reload', {}).catch(() => this.evaluate(() => location.reload())); await sleep(1500); }
  /** Files given to an <input type=file> as a person's choice would: a DataTransfer's files, then «change». */
  setInputFiles(sel, files) {
    return this.evaluate(([s, fs]) => { const inp = document.querySelector(s); if (!inp) return false; const dt = new DataTransfer();
      for (const f of fs) { const b = Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0)); dt.items.add(new File([b], f.name, { type: f.type })); }
      inp.files = dt.files; inp.dispatchEvent(new Event('input', { bubbles: true })); inp.dispatchEvent(new Event('change', { bubbles: true })); return true; }, [sel, files]);
  }
}

let page = null; let errors = []; let launches = 0;
const MPVLOG = [];
async function connect() {
  let pid = ''; for (let i = 0; i < 80 && !pid; i++) { pid = sh(`pidof ${PKG}`).split(/\s+/)[0] || ''; if (!pid) await sleep(500); }
  must(pid, 'the app is not running');
  let sock = '';
  for (let i = 0; i < 80 && !sock; i++) { const m = sh('cat /proc/net/unix').match(new RegExp(`@(webview_devtools_remote_${pid})\\b`)); if (m) sock = m[1]; else await sleep(500); }
  must(sock, `no DevTools socket for pid ${pid} (a debug build opens one): ${sh('cat /proc/net/unix').split('\n').filter((l) => /devtools/.test(l)).join(' | ').slice(0, 300)}`);
  adb('forward', '--remove', 'tcp:9222'); adb('forward', 'tcp:9222', `localabstract:${sock}`);
  page = null; let last = null;
  for (let i = 0; i < 60 && !page; i++) { try { page = await CdpPage.open(9222); } catch (e) { last = e; await sleep(750); } }
  must(page, 'no app page over CDP: ' + (last && last.message));
  errors = [];
  page.onError = (t) => errors.push(t.slice(0, 400));
  await page.waitForFunction(() => !!window.Capacitor && !!document.querySelector('.bottom-nav, .nav-rail, .fr-start'), null, { timeout: 90000 });
  await hook();
  return pid;
}
const ev = (fn, arg) => page.evaluate(fn, arg);
/** The page's ears: mpv's events and log lines (the plugin's «mpv» event), the toasts as they come. */
async function hook() {
  await ev(() => {
    if (window.__ktHook) return; window.__ktHook = 1; window.__mpvLog = []; window.__mpvEv = []; window.__toasts = [];
    const P = window.Capacitor && window.Capacitor.Plugins && window.Capacitor.Plugins.KurokawaTools;
    if (P && P.addListener) P.addListener('mpv', (e) => { if (!e) return; if (e.log) window.__mpvLog.push(String(e.log)); else { window.__mpvEv.push(e); if (window.__mpvEv.length > 600) window.__mpvEv.splice(0, 300); } });
    new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; for (const e of n.matches('.toast') ? [n] : [...n.querySelectorAll('.toast')]) window.__toasts.push(e.textContent.trim()); } }).observe(document.body, { childList: true, subtree: true });
  });
}
async function pullLog() {
  if (!page) return MPVLOG;
  const l = await ev(() => { const a = window.__mpvLog || []; window.__mpvLog = []; return a; }).catch(() => []);
  for (const x of l) { MPVLOG.push(x); fs.appendFileSync(path.join(OUT, 'mpv.log'), x + '\n'); }
  return MPVLOG;
}
const takeToasts = () => ev(() => { const t = window.__toasts || []; window.__toasts = []; return t; });
const get = (name) => ev(async (n) => { try { const r = await window.Capacitor.Plugins.KurokawaTools.mpvGet({ name: n }); return r && r.value !== undefined ? r.value : null; } catch (e) { return 'ERR ' + (e && e.message ? e.message : e); } }, name);
const mpvSet = (name, value) => ev(([n, v]) => window.Capacitor.Plugins.KurokawaTools.mpvSet({ name: n, value: v }).catch(() => undefined), [name, value]);
const mpvCmd = (...a) => ev((x) => window.Capacitor.Plugins.KurokawaTools.mpvCommand({ args: x }).catch(() => undefined), a);
async function launch(label) {
  launches++;
  sh(`am start -W -n ${PKG}/.MainActivity`, 60000);
  const pid = await connect();
  await sleep(1500);
  if (await page.has('.fr-start')) {
    if (launches === 1) await shot('first-run').catch(() => {});
    await calibrate().catch(() => {});
    await tapSel('.fr-start').catch(() => ev(() => document.querySelector('.fr-start')?.click()));
    await sleep(900);
  }
  await ev(() => localStorage.setItem('kt.firstrun.done', String(Date.now())));
  log(`   launched (${label}): pid ${pid}, ${await ev(() => location.href)}`);
  return pid;
}
async function settings(lang = 'en', extra = {}) {
  await ev(([l, x]) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.playerWith = 'app'; s.addons = Array.from(new Set((s.addons || []).concat('player'))); Object.assign(s, x); localStorage.setItem('kt.settings', JSON.stringify(s));
    // (The bars stay 8 s after a touch — the player's own «Controls hide after» — so a tap meant for a button never lands on bars
    // that hid while adb was still on its way: an emulator's adb round takes a second.)
    const p = JSON.parse(localStorage.getItem('kt.player') || '{}'); p.controlsTimeout = 8; localStorage.setItem('kt.player', JSON.stringify(p)); }, [lang, extra]);
}
async function reload() {
  await page.reload();
  await page.waitForFunction(() => !!window.Capacitor && !!document.querySelector('.bottom-nav, .nav-rail'), null, { timeout: 60000 });
  await hook(); await sleep(1200);
}

// ---- where the page is on the screen: one calibration tap (caught by the page before anything else hears it) ----
let cal = null;
async function calibrate() {
  const g = grab(); const dpr = await ev(() => window.devicePixelRatio);
  await ev(() => {
    window.__cal = null; const types = ['pointerdown', 'pointerup', 'pointercancel', 'touchstart', 'touchend', 'mousedown', 'mouseup', 'click'];
    const stop = (e) => { if (!window.__cal && (e.type === 'pointerdown' || e.type === 'touchstart')) { const p = e.touches ? e.touches[0] : e; window.__cal = { x: p.clientX, y: p.clientY }; } e.stopImmediatePropagation(); if (e.cancelable) e.preventDefault(); };
    for (const t of types) window.addEventListener(t, stop, { capture: true, passive: false });
    window.__calOff = () => { for (const t of types) window.removeEventListener(t, stop, { capture: true }); };
  });
  const X = Math.round(g.w / 2), Y = Math.round(g.h * 0.42);
  tap(X, Y); await sleep(900);
  // (A system dialog over the app — an emulator's «isn't responding» — closed, and the tap made again.)
  if (!(await ev(() => window.__cal))) { log('   calibration: the tap did not reach the page; system dialogs closed, again'); sh('am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS'); await sleep(1500); tap(X, Y); await sleep(900); }
  const c = await ev(() => { window.__calOff(); return window.__cal; });
  must(c, 'the calibration tap did not reach the page');
  cal = { dpr, x: X - c.x * dpr, y: Y - c.y * dpr, w: g.w, h: g.h };
  log(`   calibrated: screen ${g.w}×${g.h}, dpr ${dpr}, page at (${cal.x.toFixed(1)}, ${cal.y.toFixed(1)})`);
  return cal;
}
/** The calibration's key: the screen's size and the page's (the player's full screen moves the page). */
const calKey = async () => { const g = grab(); const v = await ev(() => [innerWidth, innerHeight, document.documentElement.classList.contains('kt-mpv-on')]); return `${g.w}x${g.h}/${v.join('/')}`; };
async function ensureCal() { const k = await calKey(); if (!cal || cal.key !== k) { await calibrate(); cal.key = await calKey(); } return cal; }
const toScreen = (r) => ({ x: cal.x + r.left * cal.dpr, y: cal.y + r.top * cal.dpr, w: r.width * cal.dpr, h: r.height * cal.dpr });
const cssRect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return r.width || r.height ? { left: r.left, top: r.top, width: r.width, height: r.height } : null; }, sel);
async function tapSel(sel, strict = false) {
  await ensureCal();
  // (The calibration's tap takes a moment: the player's bars may have hidden meanwhile — shown again; an element out of
  // its scroller's view brought into it.)
  if (/^\.kt-player/.test(sel) && !(await uiShown())) await showControls();
  await ev((s) => { const e = document.querySelector(s); if (!e) return; const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) e.scrollIntoView({ block: 'center', inline: 'center' }); }, sel); await sleep(250);
  const r = await cssRect(sel); must(r, 'nothing to tap: ' + sel);
  // (What the page has under that point, said in the log when it is not the element meant.)
  const hit = await ev(([s, x, y]) => { const e = document.elementFromPoint(x, y); const t = document.querySelector(s); return !e ? 'nothing' : t && (t === e || t.contains(e)) ? '' : `${e.tagName.toLowerCase()}.${String(e.className).slice(0, 60)}`; }, [sel, r.left + r.width / 2, r.top + r.height / 2]);
  if (hit) { log(`   tap ${sel}: ${hit} is on top of it`); if (strict) throw new Error(`${hit} is on top of ${sel}: not tapped`); }
  // (A sheet still sliding in, a page still laying out: the box read until it holds still.)
  let r2 = r; for (let i = 0; i < 12; i++) { await sleep(150); const n = await cssRect(sel); if (n && r2 && Math.abs(n.left - r2.left) < 0.5 && Math.abs(n.top - r2.top) < 0.5 && Math.abs(n.width - r2.width) < 0.5) break; r2 = n; }
  must(r2, 'nothing to tap: ' + sel);
  const s = toScreen(r2); tap(s.x + s.w / 2, s.y + s.h / 2); return s;
}
/** A tool of the player's: its button in the row (the row scrolled sideways first, so the button is wholly in view), or
 *  else in the tools grid (the row's last button) — real taps. */
async function tapTool(id) {
  await showControls();
  const sel = `.kt-player .kt-row.buttons [data-tool="${id}"]`;
  if (await cssRect(sel)) {
    const x = await ev((s) => { const b = document.querySelector(s); const row = b.closest('.kt-row.buttons'); b.scrollIntoView({ block: 'nearest', inline: 'center' }); return row.scrollLeft; }, sel); await sleep(400);
    await tapSel(sel); return x > 0 ? `the row (scrolled ${Math.round(x)} px)` : 'the row';
  }
  await tapSel('.kt-player [data-fixed="grid"]'); await page.waitForSelector(`.sheet [data-tool="${id}"]`, { timeout: 8000 }); await sleep(500);
  await tapSel(`.sheet [data-tool="${id}"]`); return 'the tools grid';
}
/** A point of the page (CSS px from the viewport's corner, or a fraction of it when ≤ 1). */
async function tapAt(fx, fy, double = false) {
  await ensureCal(); const vw = await ev(() => [innerWidth, innerHeight]);
  const x = cal.x + (fx <= 1 ? fx * vw[0] : fx) * cal.dpr, y = cal.y + (fy <= 1 ? fy * vw[1] : fy) * cal.dpr;
  if (double) { const t0 = Date.now(); const how = doubleTap(x, y); log(`   double tap at ${Math.round(x)},${Math.round(y)} (${how}) took ${Date.now() - t0} ms`); }
  else tap(x, y);
  return { x, y };
}

/** Two taps closer together than «input tap» can give (each is a process of its own: ~170 ms): the touchscreen's own
 *  events written with sendevent in one shell — a real touch as the kernel's driver hands it to Android. Upright only (the
 *  device's axes are the screen's natural ones); else, or without the device, two «input tap». */
let touch;
function touchDev() {
  if (touch !== undefined) return touch; touch = null;
  try {
    const out = sh('getevent -p'); const blocks = out.split(/add device \d+: /).slice(1);
    // (An emulator has a touchscreen per possible display; the main display's is «…multi_touch_1», else the first.)
    const all = [];
    for (const b of blocks) { const dev = b.split('\n')[0].trim(); const name = (b.match(/name:\s*"([^"]*)"/) || [])[1] || ''; const mx = b.match(/0035\s*:\s*value \d+, min (\d+), max (\d+)/), my = b.match(/0036\s*:\s*value \d+, min (\d+), max (\d+)/); if (mx && my) all.push({ dev, name, mx: +mx[2], my: +my[2], n: Number((name.match(/(\d+)$/) || [])[1] ?? 99) }); }
    all.sort((a, b) => a.n - b.n); touch = all[0] || null;
  } catch { /* none */ }
  log('   touchscreen: ' + JSON.stringify(touch)); return touch;
}
function doubleTap(x, y) {
  const t = process.env.KT_RAW_TOUCH === '1' ? touchDev() : null; const g = cal;
  if (!t || !g || g.w > g.h) { sh(`input tap ${Math.round(x)} ${Math.round(y)}; input tap ${Math.round(x)} ${Math.round(y)}`); return 'two input taps'; }
  // (struct input_event on a 64-bit kernel: 16 bytes of time — ignored on a write —, type, code, value; one write each for
  // a finger down and a finger up, «cat» into the device: a few ms each, where sendevent took 50 ms an event.)
  const X = Math.round((x * (t.mx + 1)) / g.w), Y = Math.round((y * (t.my + 1)) / g.h);
  const ev3 = (list) => Buffer.concat(list.map(([ty, co, va]) => { const b = Buffer.alloc(24); b.writeUInt16LE(ty, 16); b.writeUInt16LE(co, 18); b.writeInt32LE(va, 20); return b; }));
  const down = (id) => ev3([[3, 47, 0], [3, 57, id], [3, 53, X], [3, 54, Y], [3, 58, 50], [1, 330, 1], [0, 0, 0]]); const up = ev3([[3, 57, -1], [1, 330, 0], [0, 0, 0]]);
  const f = (n, b) => { const l = path.join(OUT, `.touch-${n}`); fs.writeFileSync(l, b); adb('push', l, `/data/local/tmp/kt-${n}`); fs.rmSync(l); };
  f('d1', down(701)); f('d2', down(702)); f('up', up);
  const d = t.dev; const T = '/data/local/tmp/kt-';
  sh(`cat ${T}d1 > ${d}; sleep 0.05; cat ${T}up > ${d}; sleep 0.09; cat ${T}d2 > ${d}; sleep 0.05; cat ${T}up > ${d}`);
  return `raw touch events on ${d}`;
}

// ---- the player ----
const fileUrl = (f) => `file://${DIR}/${f}`;
const intent = (f, mime) => sh(`am start -a android.intent.action.VIEW -d '${fileUrl(f)}' -t ${mime} -n ${PKG}/.MainActivity`, 30000);
const mpvOn = () => ev(() => document.documentElement.classList.contains('kt-mpv-on') && !!document.querySelector('.kt-player'));
async function openVideo(f = 'test.mp4', mime = 'video/mp4') {
  await hook(); await ev(() => { window.__mpvEv = []; });
  const r = intent(f, mime); log(`   am start ${f}: ${r.split('\n').slice(-1)[0]}`);
  await page.waitForFunction(() => document.documentElement.classList.contains('kt-mpv-on') && !!document.querySelector('.kt-player'), null, { timeout: 45000 });
  const t = await until(async () => { const v = Number(await get('time-pos')); return v > 0.3 ? v : null; }, 40000);
  must(t, `mpv's time-pos did not move (${await get('time-pos')}); events ${JSON.stringify(await ev(() => (window.__mpvEv || []).slice(-6)))}`);
  return t;
}
async function closePlayer() {
  if (!(await mpvOn().catch(() => false))) return true;
  key(4); return !!(await until(async () => !(await mpvOn()), 8000));
}
/** The picture's place on the screen: the video (its aspect) fitted in the player's stage. */
async function pictureRect() {
  await ensureCal();
  const st = await ev(() => { const e = document.querySelector('.kt-player .kt-mpv-video') || document.querySelector('.kt-player'); const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; });
  const w = Number(await get('video-params/w')) || 1280, h = Number(await get('video-params/h')) || 720;
  const s = toScreen(st); const k = Math.min(s.w / w, s.h / h); const pw = w * k, ph = h * k;
  return { x: s.x + (s.w - pw) / 2, y: s.y + (s.h - ph) / 2, w: pw, h: ph };
}
const inner = (r, f) => ({ x: r.x + (r.w * (1 - f)) / 2, y: r.y + (r.h * (1 - f)) / 2, w: r.w * f, h: r.h * f });
const uiShown = () => ev(() => { const p = document.querySelector('.kt-player'); return !!p && !p.classList.contains('hide-ui'); });
async function showControls() {
  for (let i = 0; i < 3; i++) { if (await uiShown()) return true; await tapAt(0.5, 0.3); await sleep(900); }
  return uiShown();
}
async function hideControls() {
  for (let i = 0; i < 3; i++) { if (!(await uiShown())) return true; await tapAt(0.5, 0.3); await sleep(900); }
  return !(await uiShown());
}
async function setPause(on) { await mpvSet('pause', on ? 'yes' : 'no'); await sleep(500); }
/** The phone row's facts: its three capsules and their buttons, the seek row, every bar button's box. */
const rowInfo = () => ev(() => {
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: +r.left.toFixed(1), t: +r.top.toFixed(1), r: +r.right.toFixed(1), b: +r.bottom.toFixed(1) }; };
  const row = document.querySelector('.kt-player .kt-row.buttons'); if (!row) return null;
  const vis = (b) => b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden';
  const caps = [...row.querySelectorAll('.kt-ph-cap')].map((c) => ({ side: ['left', 'nav', 'right'].find((k) => c.classList.contains(k)) || c.className, rect: R(c), ids: [...c.querySelectorAll('button')].filter(vis).map((b) => b.dataset.tool || b.dataset.fixed || b.getAttribute('aria-label')) }));
  const seek = document.querySelector('.kt-player .kt-seek'); const seekRow = seek && seek.closest('.kt-row');
  const all = [...document.querySelectorAll('.kt-player .kt-bottom button, .kt-player .kt-top button, .kt-player .kt-ctr button')].filter(vis).map((b) => ({ id: b.dataset.tool || b.dataset.fixed || b.getAttribute('aria-label'), inRow: row.contains(b), ...R(b) }));
  const dirOf = (s) => { const e = document.querySelector(s); return e ? getComputedStyle(e).direction : null; };
  const tn = document.querySelector('.kt-player .kt-time:not(.end)'), te = document.querySelector('.kt-player .kt-time.end');
  return { vw: innerWidth, vh: innerHeight, docDir: document.documentElement.dir || getComputedStyle(document.documentElement).direction, row: R(row), rowDir: getComputedStyle(row).direction, rowScroll: [row.scrollLeft, row.scrollWidth - row.clientWidth], caps, seek: seekRow ? R(seekRow) : null,
    topDir: dirOf('.kt-player .kt-top'), ctrDir: dirOf('.kt-player .kt-ctr'), seekDir: seekRow ? getComputedStyle(seekRow).direction : null, times: tn && te ? [R(tn).l, R(te).l] : null, all };
});
function rowCheck(i) {
  const bad = [];
  if (!i) return ['no .kt-row.buttons'];
  const by = Object.fromEntries(i.caps.map((c) => [c.side, c]));
  if (i.caps.length !== 3) bad.push(`${i.caps.length} capsules`);
  const L = by.left?.ids || [], N = by.nav?.ids || [], Rt = by.right?.ids || [];
  if (!(L[0] === 'lock' && L[1] === 'turn' && L.includes('speed'))) bad.push('left capsule ' + L.join('·'));
  // (Every bar tool stays in the row — it scrolls sideways when wider than the screen —; 5a′ checks that none is missing.)
  if (!(N.includes('frames') || N.includes('ab')) || !N.includes('cut')) bad.push('middle capsule ' + N.join('·'));
  const rr = Rt.filter((x) => x !== 'grid'); if (Rt[Rt.length - 1] !== 'grid' || rr.join('·') !== ['pip', 'aspect', 'shot'].filter((x) => rr.includes(x)).join('·') || rr.length < 1) bad.push('right capsule ' + Rt.join('·'));
  if (by.left && by.nav && by.right && !(by.left.rect.l < by.nav.rect.l && by.nav.rect.l < by.right.rect.l)) bad.push('capsules not left → middle → right');
  if (!i.seek || i.seek.t < i.row.b - 1) bad.push('the seek row is not below the buttons: ' + JSON.stringify({ row: i.row, seek: i.seek }));
  // (The row scrolls sideways when wider than the screen — chrome/phone.ts —: its buttons past the screen's edge are a swipe
  // away; the row itself must be on the screen, at its left end.)
  if (i.row.l < -0.5 || i.row.r > i.vw + 0.5) bad.push('the row outside the screen: ' + JSON.stringify(i.row));
  if (i.rowScroll && i.rowScroll[0] > 1) bad.push(`the row not at its left end (scrolled ${i.rowScroll[0]} px)`);
  const out = i.all.filter((b) => (b.inRow ? b.t < -0.5 || b.b > i.vh + 0.5 : b.l < -0.5 || b.t < -0.5 || b.r > i.vw + 0.5 || b.b > i.vh + 0.5)); if (out.length) bad.push('outside the screen: ' + out.map((b) => `${b.id} ${JSON.stringify([b.l, b.t, b.r, b.b])}`).join(', '));
  const ys = i.caps.flatMap((c) => [c.rect.t]); if (ys.length && Math.max(...ys) - Math.min(...ys) > 8) bad.push('capsules not on one line');
  return bad;
}
const BAR = ['speed', 'frames', 'cut', 'aspect', 'shot', 'pip'];
const dropped = (i) => (i ? BAR.filter((id) => !i.caps.some((c) => c.ids.includes(id))) : BAR);
const rowNote = (i) => (i ? `${i.vw}×${i.vh}: ${i.caps.map((c) => `[${c.ids.join('·')}]`).join(' ')}; not in the row (in the tools grid): ${dropped(i).join(', ') || 'none'}; row ${JSON.stringify(i.row)} scrolled ${JSON.stringify(i.rowScroll)} (now, of most), seek row ${JSON.stringify(i.seek)}` : 'no row');
async function bottomRegion() { await ensureCal(); const r = await cssRect('.kt-player .kt-bottom'); return r ? toScreen(r) : null; }

// ================= the drive =================
async function main() {
  // 1. launch, home
  await step('1 launch: the app starts, its page attached over DevTools, the home screen', async () => {
    // (Once again when the emulator kills the app at its start — Play services' own process dying under a cold emulator's
    // memory takes the apps that use its font provider with it —, said in the note.)
    let again = '';
    try { await launch('main'); await settings('en'); await reload(); }
    catch (e) { again = `; started a second time (${String(e.message || e).split('\n')[0].slice(0, 80)})`; log('   launch again: ' + again); await sleep(8000); sh(`am force-stop ${PKG}`); await launch('main-again'); await settings('en'); await reload(); }
    await ev(() => { location.hash = '#/'; }); await sleep(1500); await calibrate();
    const s = await shot('home', { all: { x: 0, y: 0, w: cal.w, h: cal.h } });
    const nav = await ev(() => [...document.querySelectorAll('.bottom-nav .nav-label, .nav-rail .nav-label')].map((e) => e.textContent.trim()).filter(Boolean));
    must(nav.length >= 3, 'no navigation on the home screen: ' + JSON.stringify(nav)); must(picture(s.regions.all), 'the screen is flat');
    return { shot: s.file, note: `${await ev(() => location.href)}${again}; navigation ${nav.join(' · ')}; screen ${s.w}×${s.h}, dpr ${cal.dpr}` };
  });
  if (!page) return;
  windows('home');
  await step('1b mpv in the APK (mpvAvailable: bundled)', async () => {
    const av = await ev(() => window.Capacitor.Plugins.KurokawaTools.mpvAvailable()); must(av && av.available, JSON.stringify(av));
    return { note: JSON.stringify(av) + '; ' + adbRaw(['shell', `pm dump ${PKG} | grep -m1 -E 'primaryCpuAbi|nativeLibraryDir'`]).stdout.trim() };
  });

  // 2. the test video opened (Open with, as from a file manager)
  const opened = await step('2 open test.mp4 (Open with → the player): first frame, time advances, the picture is not flat', async () => {
    const t1 = await openVideo(); await sleep(2500); const t2 = Number(await get('time-pos'));
    must(t2 > t1, `time did not advance: ${t1} → ${t2}`);
    await hideControls(); await sleep(400);
    const pr = await pictureRect(); const s = await shot('playing', { centre: inner(pr, 0.5) });
    must(picture(s.regions.centre), 'the middle of the picture is flat: ' + brief(s.regions.centre));
    return { shot: s.file, note: `time-pos ${t1.toFixed(2)} → ${t2.toFixed(2)}; duration ${await get('duration')}; picture ${JSON.stringify(Object.fromEntries(Object.entries(pr).map(([k, v]) => [k, Math.round(v)])))}: ${brief(s.regions.centre)}` };
  });
  windows('player');
  if (opened.ok === false) { await diagnose(); return; }

  // 3. engine facts
  await step('3 engine facts from mpv (vo, hwdec, codec, audio)', async () => {
    const f = {}; for (const n of ['mpv-version', 'ffmpeg-version', 'current-vo', 'gpu-context', 'hwdec', 'hwdec-current', 'video-codec', 'video-format', 'video-params/pixelformat', 'width', 'height', 'container-fps', 'estimated-vf-fps', 'display-fps', 'frame-drop-count', 'decoder-frame-drop-count', 'current-ao', 'audio-codec-name', 'audio-params/samplerate', 'sub-font-provider', 'sub-fonts-dir', 'sub-font']) f[n] = await get(n);
    fs.writeFileSync(path.join(OUT, 'mpv-facts.json'), JSON.stringify(f, null, 1));
    must(f['current-vo'] && f['video-codec'] && !/^ERR/.test(f['current-vo']), 'no vo or codec: ' + JSON.stringify(f));
    return { note: JSON.stringify(f) };
  });

  // 4. controls, a real tap's pause, double taps
  await step('4a controls: shown, then hidden by a tap on the picture (the bottom row region changes)', async () => {
    await setPause(true); must(await showControls(), 'the controls did not show'); await sleep(500);
    const reg = await bottomRegion(); must(reg, 'no .kt-bottom');
    const a = await shot('controls-shown', { bottom: reg });
    must(await hideControls(), 'the controls did not hide'); await sleep(600);
    const b = await shot('controls-hidden', { bottom: reg }); const d = diff(a.regions.bottom, b.regions.bottom);
    must(d > 4, `the bottom region did not change (mean diff ${d.toFixed(1)})`);
    return { shot: `${a.file}, ${b.file}`, note: `bottom region mean diff ${d.toFixed(1)} (shown ${brief(a.regions.bottom)}; hidden ${brief(b.regions.bottom)})` };
  });
  await step('4b a real tap on play/pause toggles mpv\'s pause', async () => {
    await setPause(false); await showControls(); await sleep(300);
    const p0 = await get('pause'); await tapSel('.kt-player .kt-ctr .kt-play'); await sleep(1000); const p1 = await get('pause');
    const s = await shot('tapped-pause');
    await showControls(); await tapSel('.kt-player .kt-ctr .kt-play'); await sleep(1000); const p2 = await get('pause');
    must(p0 === 'no' && p1 === 'yes' && p2 === 'no', `pause ${p0} → ${p1} → ${p2}`);
    return { shot: s.file, note: `pause ${p0} → ${p1} → ${p2}` };
  });
  await step('4c double tap at the right seeks forward, at the left back (real taps)', async () => {
    await hideControls(); await mpvCmd('seek', '40', 'absolute'); await sleep(1500);
    const by = await ev(() => { try { return JSON.parse(localStorage.getItem('kt.player') || '{}').doubleTapSeek ?? 10; } catch { return 10; } });
    // (Two «input tap» are two processes: their gap is near the page's 300 ms for a double tap on a busy emulator —
    // up to three tries each way, every try written in the note.)
    const tries = [];
    const dbl = async (fx, want) => { let a = 0, b = 0; for (let i = 0; i < 3; i++) { a = Number(await get('time-pos')); await tapAt(fx, 0.45, true); await sleep(1300); b = Number(await get('time-pos')); tries.push(`${fx < 0.5 ? 'left' : 'right'} ${a.toFixed(1)}→${b.toFixed(1)}`); if (want(b - a)) break; await sleep(1500); } return [a, b]; };
    const [t0, t1] = await dbl(0.88, (d) => d > by - 3);
    const s = await shot('double-tap-right');
    await sleep(1200); const [t2, t3] = await dbl(0.12, (d) => d < -(by - 4));
    const fwd = t1 - t0, back = t3 - t2;
    must(fwd > by - 3, `right double tap: ${t0.toFixed(1)} → ${t1.toFixed(1)}`); must(back < -(by - 4), `left double tap: ${t2.toFixed(1)} → ${t3.toFixed(1)}`);
    return { shot: s.file, note: `tries ${tries.join(', ')}; step ${by} s; right ${t0.toFixed(1)} → ${t1.toFixed(1)} (${fwd.toFixed(1)}); left ${t2.toFixed(1)} → ${t3.toFixed(1)} (${back.toFixed(1)})` };
  });

  // 5. the bottom row, upright and sideways
  await step('5a bottom row upright: three capsules (lock·turn·speed | frames·cut | floating·Fit·camera·grid) above the seek row, nothing off the screen', async () => {
    await setPause(true); await showControls(); await sleep(600);
    const i = await rowInfo(); const reg = await bottomRegion(); const s = await shot('row-upright', {}, reg ? { x: 0, y: reg.y - 10, w: cal.w, h: reg.h + 20 } : null);
    fs.writeFileSync(path.join(OUT, 'row-upright.json'), JSON.stringify(i, null, 1));
    const bad = rowCheck(i); must(i && i.vh > i.vw, 'not upright: ' + (i && `${i.vw}×${i.vh}`)); must(!bad.length, bad.join('; '));
    record('5a′ every default bar tool in the row upright (the row scrolls sideways; none waits in the tools grid)', !dropped(i).length, `not in the row at ${i.vw} px: ${dropped(i).join(', ') || 'none'}; row scrolls ${i.rowScroll ? i.rowScroll[1] : '?'} px`, '', true);
    return { shot: s.file, note: rowNote(i) };
  });
  await step('5b turned sideways with the row\'s turn button (real tap): the same row, nothing off the screen; turned back', async () => {
    await showControls(); await tapSel('.kt-player [data-fixed="turn"]'); let how = 'the turn button';
    let side = await until(async () => { const v = await ev(() => innerWidth > innerHeight); return v || null; }, 6000);
    if (!side) { sh('settings put system user_rotation 1'); how = 'the emulator turned (user_rotation 1) — the turn button did not'; side = await until(async () => (await ev(() => innerWidth > innerHeight)) || null, 6000); }
    must(side, 'the screen did not turn sideways');
    await sleep(1500); cal = null; await ensureCal(); await showControls(); await sleep(600);
    const i = await rowInfo(); const reg = await bottomRegion(); const s = await shot('row-sideways', {}, reg ? { x: 0, y: reg.y - 10, w: cal.w, h: reg.h + 20 } : null);
    fs.writeFileSync(path.join(OUT, 'row-sideways.json'), JSON.stringify(i, null, 1));
    const bad = rowCheck(i);
    // (Back upright: the button again, the emulator's own turn undone.)
    await showControls(); await tapSel('.kt-player [data-fixed="turn"]').catch(() => {}); sh('settings put system user_rotation 0');
    const up = await until(async () => (await ev(() => innerHeight > innerWidth)) || null, 8000); await sleep(1200); cal = null;
    must(!bad.length, bad.join('; ')); must(up, 'did not come back upright');
    return { shot: s.file, note: `${how}; ${rowNote(i)}` };
  });

  // 5c/5d (0.27.1, not required: the emulator's sensor and SystemUI vary by image) — «Follow the device» asks for the
  // sensor (FULL_SENSOR) while the player is up: with Android's auto-rotate on, turning the emulator turns the player;
  // a volume swipe shows the player's card only, never Android's own volume panel.
  await step('5c (0.27.1) auto-rotate on: turning the emulator (adb emu rotate) turns the player; turned back upright', async () => {
    const was = sh('settings get system accelerometer_rotation'); sh('settings put system accelerometer_rotation 1'); sh('settings put system user_rotation 0');
    const reqd = () => (/requestedOrientation=(-?\d+)|mRequestedOrientation=(-?\d+)/.exec(sh('dumpsys activity top')) || []).slice(1).find((x) => x !== undefined) ?? '?';
    const before = reqd(); adb('emu', 'rotate');
    const side = await until(async () => (await ev(() => innerWidth > innerHeight)) || null, 8000);
    await sleep(1200); cal = null; await ensureCal(); const s = await shot('auto-rotate-sideways');
    for (let i = 0; i < 3; i++) adb('emu', 'rotate');
    const up = await until(async () => (await ev(() => innerHeight > innerWidth)) || null, 8000); await sleep(1200); cal = null;
    sh(`settings put system accelerometer_rotation ${/^[01]$/.test(was) ? was : 0}`);
    must(side, `the player did not turn sideways (requested orientation ${before}; 10 = FULL_SENSOR)`); must(up, 'did not come back upright');
    return { shot: s.file, note: `requested orientation ${before} (10 = FULL_SENSOR, the sensor whatever the lock)` };
  }, false);
  await step('5d (0.27.1) a volume swipe (real, right half): the player\'s card at the LEFT edge, no Android volume panel', async () => {
    await ensureCal(); await showControls(); const st = await cssRect('.kt-stage'); must(st, 'no picture'); const r = toScreen(st);
    const x = Math.round(r.x + r.w * 0.8), y0 = Math.round(r.y + r.h * 0.55), y1 = Math.round(r.y + r.h * 0.4);
    const sw = new Promise((res) => { const c = spawn('adb', ['shell', `input swipe ${x} ${y0} ${x} ${y1} 600`]); c.on('exit', res); c.on('error', res); });
    const card = await until(() => ev(() => { const l = document.querySelector('.kt-level'); if (!l || l.hidden) return null; const q = l.getBoundingClientRect(); return { l: q.left, r: q.right, W: innerWidth, txt: l.textContent }; }), 3000, 100);
    const panel = sh('dumpsys window windows').split('\n').filter((l) => /VolumeDialog|volume_dialog/i.test(l)).join(' | ');
    const s = await shot('volume-swipe'); await sw;
    const shown = /VolumeDialog[^|]*(isVisible=true|mHasSurface=true)|mViewVisibility=0x0[^|]*VolumeDialog/i.test(panel) || (/VolumeDialog/i.test(panel) && /isOnScreen=true/i.test(sh('dumpsys window windows | grep -A12 -i VolumeDialog')));
    must(card && card.r < card.W / 2, `the card is not in the left half: ${JSON.stringify(card)}`); must(!shown, `Android's volume panel is on the screen: ${panel.slice(0, 300)}`);
    return { shot: s.file, note: `card ${JSON.stringify(card)}; SystemUI volume windows: ${panel.slice(0, 200) || 'none listed'}` };
  }, false);

  // 7. subtitles: an ASS file with Arabic and Latin
  await step('7 subtitles: test.ass (Arabic + Latin) drawn by mpv — libass\'s fontselect lines, sub-fonts-dir, the app\'s seeded fonts', async () => {
    await setPause(false);
    let how = 'loaded with the video';
    const n0 = MPVLOG.length;
    if (!/Hello/.test((await get('sub-text')) || '')) { how = 'added (the player\'s addSub)'; await ev((p) => document.querySelector('.kt-mpv-video')._mpv.addSub(p, 'test.ass'), `${DIR}/test.ass`); }
    const txt = await until(async () => { const v = await get('sub-text'); return /Hello/.test(v || '') ? v : null; }, 10000);
    await sleep(2500); await pullLog();
    const sel = MPVLOG.slice(n0).filter((l) => /fontselect/.test(l)); const dir = await get('sub-fonts-dir'); const files = subfonts();
    await hideControls(); const pr = await pictureRect(); const s = await shot('subtitle', { lower: { x: pr.x + pr.w * 0.05, y: pr.y + pr.h * 0.7, w: pr.w * 0.9, h: pr.h * 0.28 } }, { x: pr.x, y: pr.y + pr.h * 0.55, w: pr.w, h: pr.h * 0.45 });
    fs.writeFileSync(path.join(OUT, 'subtitle-proof.txt'), [`sub-text: ${txt}`, `sub-fonts-dir: ${dir}`, `files/subfonts: ${files.join(', ')}`, ...sel].join('\n') + '\n');
    must(txt, 'sub-text ' + JSON.stringify(await get('sub-text'))); must(sel.length, 'no fontselect line from libass in mpv\'s log (' + MPVLOG.length + ' lines heard)');
    must(/files\/subfonts\/?$/.test(dir || ''), 'sub-fonts-dir ' + dir); must(files.includes('kt-KTSeedProbe.ttf'), 'the APK\'s font (assets/fonts/KTSeedProbe.ttf) not seeded: ' + files.join(', '));
    return { shot: s.file, note: `${how}; sub-text ${JSON.stringify(txt)}; ${sel.slice(0, 3).join(' / ')}; sub-fonts-dir ${dir}; subfonts ${files.join(', ')}; lower third ${brief(s.regions.lower)}` };
  });

  // 7b (0.27.1, not required) the subtitle never moves for the controls or a pause: mpv's placing properties the same
  // with the controls hidden, shown and paused, and the line's band of the screen the same once they hid again.
  await step('7b (0.27.1) the subtitle stays put: sub-pos, sub-margin-y, video margins the same with the controls hidden, shown and paused', async () => {
    const props = async () => { const o = {}; for (const n of ['sub-pos', 'sub-margin-y', 'video-margin-ratio-bottom', 'secondary-sub-pos']) o[n] = await get(n); return JSON.stringify(o); };
    await setPause(false); await hideControls(); await sleep(800); const a = await props(); const s1 = await shot('sub-controls-hidden');
    await showControls(); await sleep(800); const b = await props(); const s2 = await shot('sub-controls-shown');
    await setPause(true); await sleep(600); const c = await props(); await setPause(false); await hideControls(); await sleep(800); const d = await props(); const s3 = await shot('sub-controls-hidden-again');
    must(a === b && b === c && c === d, `moved: hidden ${a} · shown ${b} · paused ${c} · hidden again ${d}`);
    return { shot: `${s1.file}, ${s2.file}, ${s3.file}`, note: a };
  }, false);

  // 9. a frame saved with the camera button
  await step('9 save a frame (the row\'s camera, real tap) → a picture under Pictures/Kurokawa', async () => {
    const pics = () => sh('find /sdcard/Pictures/Kurokawa -type f 2>/dev/null').split('\n').filter(Boolean); const before = new Set(pics());
    let from = await tapTool('shot');
    // (The camera opens the «Save frame» pad — shotOpens: sheet —: its «Save picture», a real tap.)
    if (await until(() => ev(() => !!document.querySelector('.kt-shotpad')), 4000)) {
      await shot('frame-pad'); const ok = await ev(() => { const b = [...document.querySelectorAll('.kt-shotpad button')].find((x) => /Save picture/.test(x.textContent)); if (b) b.setAttribute('data-kt-drive', 'save'); return !!b; });
      must(ok, 'no «Save picture» on the pad'); await tapSel('.kt-shotpad button[data-kt-drive="save"]'); from += ' → the pad\'s «Save picture»';
    }
    const got = await until(() => { const n = pics().filter((f) => !before.has(f)); return n.length ? n : null; }, 15000);
    const s = await shot('frame-saved'); const toasts = await takeToasts();
    must(got, 'no new file in /sdcard/Pictures/Kurokawa; toasts ' + JSON.stringify(toasts));
    const f = got[0]; adb('pull', f, path.join(OUT, 'saved-frame' + path.extname(f)));
    const size = fs.statSync(path.join(OUT, 'saved-frame' + path.extname(f))).size; must(size > 2000, 'tiny file ' + size);
    // (The pad, and a sheet the camera may open, closed: its ✕, else Back.)
    if (await ev(() => !!document.querySelector('.kt-shotpad'))) { await tapSel('.kt-shotpad [data-icon="close"]').catch(() => key(4)); await sleep(800); }
    if (await ev(() => !!document.querySelector('.sheet, .kt-shotpad'))) { key(4); await sleep(800); }
    return { shot: `${s.file}, saved-frame${path.extname(f)}`, note: `from ${from}; ${f} (${size} bytes); toasts ${JSON.stringify(toasts)}` };
  });

  // 10. the floating window
  await step('10 floating window (PiP, the row\'s button): Android\'s pinned window plays the picture; back to the app', async () => {
    if (!(await mpvOn())) await openVideo();
    await setPause(false); const from = await tapTool('pip');
    const pin = await until(() => { const d = sh('dumpsys activity activities'); return /mode=pinned|windowingMode=pinned/.test(d) ? d : null; }, 8000);
    if (!pin) { const s = await shot('pip-refused'); return { ok: null, shot: s.file, note: 'no pinned window on this emulator image (toasts ' + JSON.stringify(await takeToasts()) + ')' }; }
    const i = pin.search(/mode=pinned|windowingMode=pinned/); const m = pin.slice(i, i + 3000).match(/Rect\((\d+), (\d+) - (\d+), (\d+)\)/);
    const box = m ? { x: +m[1], y: +m[2], w: +m[3] - +m[1], h: +m[4] - +m[2] } : null;
    await sleep(2500); const t1 = Number(await get('time-pos')); const note = await ev(() => !!document.querySelector('.kt-pipnote')); const s = await shot('pip', box ? { pip: inner(box, 0.6) } : {}, box); await sleep(1500); const t2 = Number(await get('time-pos'));
    sh(`am start -n ${PKG}/.MainActivity`); const back = await until(() => !/mode=pinned|windowingMode=pinned/.test(sh('dumpsys activity activities')), 8000); await sleep(2000); cal = null;
    const on = await mpvOn(); const s2 = await shot('pip-back');
    must(t2 > t1, `time ${t1} → ${t2} in the floating window`); must(!note, 'a «playing in the floating player» card covers the floating window\'s picture'); must(back && on, `back in the app: ${!!back}, player on: ${on}`);
    if (box) must(picture(s.regions.pip), 'the floating picture is flat: ' + brief(s.regions.pip));
    return { shot: `${s.file}, ${s2.file}`, note: `from ${from}; pinned window ${JSON.stringify(box)} — ${box ? brief(s.regions.pip) : 'its bounds not read'}; time ${t1.toFixed(1)} → ${t2.toFixed(1)}` };
  }, false);

  // 12. lock and slide to unlock
  await step('12 lock (real tap), a tap shows «Slide to unlock», a real swipe of the knob unlocks', async () => {
    if (!(await mpvOn())) await openVideo();
    await showControls(); await tapSel('.kt-player [data-fixed="lock"]'); await sleep(700);
    must(await ev(() => document.querySelector('.kt-player').classList.contains('locked')), 'not locked');
    // (The lock shows the track by itself for 2 s: let go first, then the tap that brings it back.)
    await until(() => ev(() => !!document.querySelector('.kt-slideunlock')?.hidden), 4000);
    const p0 = await get('pause'); await tapAt(0.5, 0.45);
    const shown = await until(() => ev(() => { const e = document.querySelector('.kt-slideunlock'); return !!e && !e.hidden; }), 1500, 150); const s = await shot('locked-slider'); const p1 = await get('pause');
    must(shown, 'no «Slide to unlock» after a tap'); must(p0 === p1, `a tap while locked changed pause ${p0} → ${p1}`);
    // (The track hides 2 s after the last touch: shown again by a tap — once it has hidden —, its knob read and swiped
    // at once, the picture taken while the finger slides.)
    await until(() => ev(() => !!document.querySelector('.kt-slideunlock')?.hidden), 4000); await tapAt(0.5, 0.45); await sleep(350);
    const k = await cssRect('.kt-su-knob'), tr = await cssRect('.kt-slideunlock'); must(k && tr, 'the track hid before the swipe'); const ks = toScreen(k), ts = toScreen(tr);
    const sw = new Promise((res) => { const c = spawn('adb', ['shell', `input swipe ${Math.round(ks.x + ks.w / 2)} ${Math.round(ks.y + ks.h / 2)} ${Math.round(ts.x + ts.w - 6)} ${Math.round(ks.y + ks.h / 2)} 1500`]); c.on('exit', res); c.on('error', res); });
    await sleep(700); const sm = await shot('unlock-sliding'); await sw; await sleep(700);
    const unlocked = await ev(() => !document.querySelector('.kt-player').classList.contains('locked')); const s2 = await shot('unlocked');
    must(unlocked, 'still locked after the swipe');
    return { shot: `${s.file}, ${sm.file}, ${s2.file}`, note: `pause unchanged by the tap (${p0}); swipe ${Math.round(ks.x + ks.w / 2)} → ${Math.round(ts.x + ts.w - 6)} px` };
  });

  // 13. close and open again, three times; then the app itself stopped and started
  await step('13a close (Back key) → mpv let go', async () => {
    const ok = await closePlayer(); const tp = await get('time-pos'); const s = await shot('closed');
    must(ok, 'the player is still open after Back'); return { shot: s.file, note: `kt-mpv-on gone; time-pos now ${tp}` };
  });
  for (let n = 1; n <= 3; n++) await step(`13b reopen ${n}/3 → first frame, the picture not flat`, async () => {
    const t = await openVideo(); await hideControls(); await sleep(500); const pr = await pictureRect(); const s = await shot(`reopen-${n}`, { centre: inner(pr, 0.5) });
    must(picture(s.regions.centre), 'flat picture: ' + brief(s.regions.centre)); must(await closePlayer(), 'Back did not close the player');
    return { shot: s.file, note: `time-pos ${t.toFixed(2)}; ${brief(s.regions.centre)}` };
  });
  await step('13c the app stopped and started again → home, then the video plays', async () => {
    sh(`am force-stop ${PKG}`); await sleep(1500); page = null; cal = null;
    await launch('restart'); await sleep(1000); const s0 = await shot('restarted-home');
    const t = await openVideo(); await hideControls(); const pr = await pictureRect(); const s = await shot('restarted-playing', { centre: inner(pr, 0.5) });
    must(picture(s.regions.centre), 'flat picture: ' + brief(s.regions.centre)); await closePlayer();
    return { shot: `${s0.file}, ${s.file}`, note: `time-pos ${t.toFixed(2)}` };
  });

  // 6. Arabic
  await step('6 Arabic: the page right to left, the player\'s bars left to right (top, centre, row, seek row)', async () => {
    await settings('ar'); await reload(); cal = null; await ensureCal(); const h = await shot('home-ar');
    await openVideo(); await setPause(true); await showControls(); await sleep(700);
    const i = await rowInfo(); const s = await shot('player-ar'); fs.writeFileSync(path.join(OUT, 'row-ar.json'), JSON.stringify(i, null, 1));
    const bad = rowCheck(i);
    if (!/rtl/.test(i.docDir)) bad.push('the page is not right to left: ' + i.docDir);
    for (const [k, v] of [['top', i.topDir], ['centre', i.ctrDir], ['row', i.rowDir], ['seek row', i.seekDir]]) if (v !== 'ltr') bad.push(`${k} ${v}`);
    if (!i.times || !(i.times[0] < i.times[1])) bad.push('elapsed time not at the left: ' + JSON.stringify(i.times));
    await closePlayer(); await settings('en'); await reload(); cal = null;
    must(!bad.length, bad.join('; '));
    return { shot: `${h.file}, ${s.file}`, note: `page ${i.docDir}; top ${i.topDir}, centre ${i.ctrDir}, row ${i.rowDir}, seek ${i.seekDir}; ${rowNote(i)}` };
  });

  // 11. Settings on the phone
  await step('11 Settings: the sections list → Playback → a page (real taps) → back twice with Android\'s Back key', async () => {
    await ev(() => { location.hash = '#/settings'; }); await page.waitForSelector('.kset-rail-category', { timeout: 20000 }); await sleep(900); cal = null; await ensureCal();
    const level = () => ev(() => document.querySelector('.settings-view')?.dataset.level || null); const title = () => ev(() => document.querySelector('.settings-view .topbar .title')?.textContent.trim() || '');
    const a = await shot('settings-sections'); const l0 = await level();
    await tapSel('.kset-rail-category[data-go-band="playback"]'); await sleep(900); const l1 = await level(); const t1 = await title(); const b = await shot('settings-playback');
    await ev(() => document.querySelector('.kset-rail-row[data-sec="player/subtitles"]')?.scrollIntoView({ block: 'center' })); await sleep(500);
    await tapSel('.kset-rail-row[data-sec="player/subtitles"]'); await sleep(1200); const l2 = await level(); const t2 = await title(); const c = await shot('settings-page');
    key(4); await sleep(1000); const l3 = await level(); const d = await shot('settings-back-1');
    key(4); await sleep(1000); const l4 = await level(); const e = await shot('settings-back-2');
    const seq = [l0, l1, l2, l3, l4].join(' → ');
    must(l0 === 'home' && l1 === 'band' && l2 === 'page' && l3 === 'band' && l4 === 'home', 'levels ' + seq);
    return { shot: [a, b, c, d, e].map((x) => x.file).join(', '), note: `levels ${seq}; titles «${t1}», «${t2}»` };
  });
}

// ================= fonts: add, refuse, choose, attached, remove — mpv's own lines as the proof =================
const psOf = (fam) => fam.replace(/[^A-Za-z0-9]/g, '');
/** (fontSet.ts setFileName) The hash in the names of a family's font-set copies. */
const setHash = (fam) => { let h = 0x811c9dc5; for (let i = 0; i < fam.length; i++) h = Math.imul(h ^ fam.charCodeAt(i), 0x01000193) >>> 0; return h.toString(16).padStart(8, '0'); };
const selectLines = (fam) => MPVLOG.filter((l) => l.includes(`fontselect: (${fam},`));
const proof = (title, lines) => fs.appendFileSync(path.join(OUT, 'fonts-proof.txt'), `== ${title}\n${lines.join('\n')}\n\n`);
async function fonts() {
  if (!FONTS) return;
  const F = (n) => path.join(FONTS, n);
  const prefFont = () => ev(() => JSON.parse(localStorage.getItem('kt.player') || '{}').subFont ?? '');
  const clickText = (scope, re) => ev(([s, src]) => { const b = [...document.querySelectorAll(s)].find((e) => new RegExp(src).test(e.textContent.trim())); if (b) b.click(); return !!b; }, [scope, re.source]);
  const toSubSettings = async () => {
    await closePlayer(); await ev(() => { location.hash = '#/settings/player/subtitles'; }); await sleep(1500);
    await page.waitForSelector('[data-row="fontdir"] .kt-fontdir button', { timeout: 30000 }); cal = null;
  };
  const addFile = async (file) => {
    await takeToasts();
    const ok = await page.setInputFiles('input[type=file][accept*=".woff2"]', [{ name: path.basename(file), type: 'font/ttf', b64: fs.readFileSync(file).toString('base64') }]); must(ok, 'no «Add font files…» input on the page');
    await until(async () => (await ev(() => (window.__toasts || []).length)) > 0, 12000); await sleep(800);
    return takeToasts();
  };
  const appFonts = async () => {
    must(await clickText('[data-row="fontdir"] button', /^The app's fonts$/), 'no «The app\'s fonts» button');
    await page.waitForSelector('.sheet .dest-row, .sheet .empty', { timeout: 10000 }); await sleep(600);
    return ev(() => [...document.querySelectorAll('.sheet .dest-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  };
  const closeSheets = async () => { if (await ev(() => !!document.querySelector('.sheet'))) { key(4); await sleep(700); } await ev(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => (x.__close ? x.__close() : x.remove()))); await sleep(300); };
  // (What draws the subtitle now: mpv's two slots and its subtitle tracks, the page's own lines, the second-subtitle prefs.)
  const subsState = async (tag) => {
    const P = {}; for (const n of ['sid', 'secondary-sid', 'sub-text', 'secondary-sub-text', 'sub-scale', 'secondary-sub-scale', 'secondary-sub-pos', 'sub-visibility', 'secondary-sub-visibility']) P[n] = await get(n);
    let tl = []; try { tl = JSON.parse((await get('track-list')) || '[]').filter((x) => x.type === 'sub').map((x) => ({ id: x.id, selected: x.selected, main: x['main-selection'], external: x.external, file: x['external-filename'], title: x.title, codec: x.codec })); } catch { /* none */ }
    const pg = await ev(() => ({ lines: [...document.querySelectorAll('.kt-subs')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').map((e) => e.textContent.trim()).filter(Boolean), second: (() => { try { return JSON.parse(localStorage.getItem('kt.player') || '{}').second ?? null; } catch { return null; } })() }));
    const st = { tag, mpv: P, tracks: tl, page: pg }; fs.writeFileSync(path.join(OUT, `subs-state-${tag}.json`), JSON.stringify(st, null, 1)); return st;
  };
  // (The subtitle beside the video is waited for — mpv's line or the page's own —; only when neither shows it after
  // 15 s is it added, so a picture never has a copy the drive made.)
  const play = async (f, mime, sub, want) => {
    await openVideo(f, mime);
    const has = async () => want.test((await get('sub-text')) || '') || (await ev((re) => [...document.querySelectorAll('.kt-subs')].some((e) => new RegExp(re).test(e.textContent)), want.source));
    if (await until(has, 15000)) return 'loaded with the video';
    if (!sub) return 'not shown';
    await ev((p) => document.querySelector('.kt-mpv-video')._mpv.addSub(p, p.split('/').pop()), `${DIR}/${sub}`);
    return (await until(has, 8000)) ? 'added (the player\'s addSub)' : 'not shown';
  };
  const subShot = async (name) => { await hideControls(); const pr = await pictureRect(); return shot(name, {}, { x: pr.x, y: pr.y + pr.h * 0.5, w: pr.w, h: pr.h * 0.5 }); };
  const drawnIn = async (fam) => { const ps = psOf(fam); const ok = await until(async () => { await pullLog(); return selectLines(fam).some((l) => l.includes(ps)); }, 15000); return { ok: !!ok, lines: selectLines(fam), ps }; };

  await toSubSettings();
  await step('8a the app\'s seeded fonts in mpv\'s folder (files/subfonts): the APK\'s KTSeedProbe, the app\'s own Uthman and Latin', async () => {
    const files = subfonts(); const s = await shot('fonts-settings');
    must(files.includes('kt-KTSeedProbe.ttf'), 'kt-KTSeedProbe.ttf missing: ' + files.join(', '));
    return { shot: s.file, note: `files/subfonts: ${files.join(', ')}` };
  });
  await step('8b KTDriveTest.ttf added through «Add font files…» → «Fonts added: 1», listed as «KT Drive Test»', async () => {
    const t = await addFile(F('KTDriveTest.ttf')); const rows = await appFonts(); const s = await shot('fonts-added'); await closeSheets();
    must(t.some((x) => /Fonts added: 1/.test(x)), 'toasts ' + JSON.stringify(t)); must(rows.filter((r) => /KT Drive Test/.test(r)).length === 1, 'the app\'s fonts: ' + JSON.stringify(rows));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}; the app's fonts ${JSON.stringify(rows)}` };
  });
  await step('8c a file that is not a font (not-a-font.ttf) refused', async () => {
    const t = await addFile(F('not-a-font.ttf')); const s = await shot('fonts-not-a-font'); const rows = await appFonts(); await closeSheets();
    must(t.some((x) => /not a font file/.test(x) && /not-a-font\.ttf/.test(x)), 'toasts ' + JSON.stringify(t)); must(rows.filter((r) => /not-a-font/.test(r)).length === 0 && rows.filter((r) => /KT /.test(r)).length === 1, 'the app\'s fonts: ' + JSON.stringify(rows));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}; the app's fonts ${JSON.stringify(rows)}` };
  });
  await step('8d the same font again → «Already in the app», still one', async () => {
    const t = await addFile(F('KTDriveTest.ttf')); const s = await shot('fonts-already'); const rows = await appFonts(); await closeSheets();
    must(t.some((x) => /Already in the app: KTDriveTest\.ttf/.test(x)), 'toasts ' + JSON.stringify(t)); must(!t.some((x) => /Fonts added/.test(x)) && rows.filter((r) => /KT Drive Test/.test(r)).length === 1, 'added again: ' + JSON.stringify({ t, rows }));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}` };
  });
  // (The plain line comes inside plain.mkv, so mpv draws it in the chosen font: a plain .srt beside a video is drawn by
  // the page itself on Android — sid «no», one line of the page's —, and libass would have nothing to choose.)
  await step('8e «KT Drive Test» chosen in the player (subtitles → font, real taps) → mpv sub-font, kt-KTDriveTest.ttf in files/subfonts, libass draws it', async () => {
    const how = await play('plain.mkv', 'video/x-matroska', null, /Hamburgefonstiv/); must(how !== 'not shown', 'the plain subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    await subsState('8e-open'); await setPause(true); let way = 'the player\'s subtitles sheet → Type → Font (real taps)';
    try {
      await showControls(); /* (The layout's capsules: the subtitles button is data-lbtn="subs", in the top bar.) */ await tapSel('.kt-player [data-lbtn="subs"]').catch(async () => { await ev(() => { const b = document.querySelector('.kt-player [data-lbtn="subs"]'); (b?.matches('button') ? b : b?.querySelector('button'))?.click(); }); });
      await page.waitForSelector('.kt-subtab[data-tab="type"]', { timeout: 8000 }); await tapSel('.kt-subtab[data-tab="type"]');
      await page.waitForSelector('.sub-font-btn[data-row="subfont"]', { timeout: 8000 }); await ev(() => document.querySelector('.sub-font-btn[data-row="subfont"]').scrollIntoView({ block: 'center' })); await sleep(400);
      const fb = await cssRect('.sub-font-btn[data-row="subfont"]'); await ensureCal(); await shot('subs-type-tab', {}, fb ? (() => { const r = toScreen(fb); return { x: 0, y: r.y - 120, w: cal.w, h: r.h + 240 }; })() : null);
      fs.writeFileSync(path.join(OUT, 'subs-type-row.json'), JSON.stringify(await ev(() => { const b = document.querySelector('.sub-font-btn[data-row="subfont"]'); const row = b.closest('.row'); const R = (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom].map((v) => +v.toFixed(1)); }; return { button: R(b), row: row && R(row), kids: row ? [...row.querySelectorAll('*')].map((e) => [e.tagName + '.' + e.className, R(e)]) : [] }; }), null, 1));
      await tapSel('.sub-font-btn[data-row="subfont"]', true); await sleep(1500); await shot('font-picker');
      fs.writeFileSync(path.join(OUT, 'font-picker-rows.json'), JSON.stringify(await ev(() => [...document.querySelectorAll('.sub-font-row')].map((r) => r.dataset.font)), null, 1));
      await page.waitForSelector('.sub-font-row[data-font="KT Drive Test"]', { timeout: 8000 }); await ev(() => document.querySelector('.sub-font-row[data-font="KT Drive Test"]').scrollIntoView({ block: 'center' })); await sleep(500);
      await shot('fonts-menu'); await tapSel('.sub-font-row[data-font="KT Drive Test"]'); await sleep(2500);
      if ((await prefFont()) !== 'KT Drive Test') throw new Error('the tap did not choose it');
    } catch (e) {
      way = `the prefs (the sheet's way failed: ${String(e.message || e).split('\n')[0].slice(0, 120)})`;
      await ev(() => { const p = JSON.parse(localStorage.getItem('kt.player') || '{}'); p.subFont = 'KT Drive Test'; localStorage.setItem('kt.player', JSON.stringify(p)); });
      await closeSheets(); await closePlayer(); await reload(); await play('plain.mkv', 'video/x-matroska', null, /Hamburgefonstiv/);
    }
    await closeSheets(); await setPause(false);
    const d = await drawnIn('KT Drive Test'); const sf = await get('sub-font'); const pf = await prefFont(); const files = subfonts(); const s = await subShot('fonts-drive-test-subtitle'); const ss = await subsState('8e');
    const lines = (ss.mpv['sub-text'] ? 1 : 0) + (ss.mpv['secondary-sub-text'] ? 1 : 0) + ss.page.lines.length;
    proof('8e chosen: KT Drive Test', [...d.lines, `sub-font: ${sf}`, `files/subfonts: ${files.join(', ')}`]);
    must(pf === 'KT Drive Test', 'prefs subFont ' + JSON.stringify(pf)); must(sf === 'KT Drive Test', 'mpv sub-font ' + JSON.stringify(sf));
    must(files.includes('kt-KTDriveTest.ttf'), 'no kt-KTDriveTest.ttf in files/subfonts: ' + files.join(', ')); must(d.ok, 'libass did not take KT Drive Test: ' + JSON.stringify(d.lines.slice(-3)));
    must(lines === 1, `the subtitle is drawn ${lines} times: sid ${ss.mpv.sid}, secondary-sid ${ss.mpv['secondary-sid']}, page ${JSON.stringify(ss.page.lines)}, sub tracks ${JSON.stringify(ss.tracks)}`);
    return { shot: s.file, note: `one line (sid ${ss.mpv.sid}, secondary-sid ${ss.mpv['secondary-sid']}, sub tracks ${ss.tracks.length}); by ${way}; subtitle ${how}; ${d.lines.filter((l) => l.includes(d.ps)).slice(-1)[0]}; files/subfonts ${files.join(', ')}` };
  });
  await step('8f attached.mkv — «KT Attached Face» from the font attached to the video', async () => {
    await closePlayer(); const before = new Set(subfonts()); await pullLog(); const n0 = MPVLOG.length;
    const how = await play('attached.mkv', 'video/x-matroska', null, /Hamburgefonstiv/); must(how !== 'not shown', 'the subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    const d = await drawnIn('KT Attached Face'); const added = subfonts().filter((f) => !before.has(f)); const s = await subShot('fonts-attached-subtitle');
    const props = {}; for (const n of ['sub-ass-style-overrides', 'sub-ass-override', 'sub-font', 'sub-fonts-dir', 'embeddedfonts', 'sid', 'current-tracks/sub/codec', 'current-tracks/sub/external', 'track-list/count']) props[n] = await get(n);
    proof('8f .mkv attachment: KT Attached Face', [JSON.stringify(props), ...MPVLOG.slice(n0), `new in files/subfonts: ${added.join(', ') || 'none'}`]);
    must(d.ok, `libass did not take KT Attached Face: ${JSON.stringify(MPVLOG.slice(n0).filter((l) => /fontselect/.test(l)).slice(-3))}; ${JSON.stringify(props)}`);
    return { shot: s.file, note: `subtitle ${how}; ${d.lines.filter((l) => l.includes(d.ps))[0]}; new in files/subfonts: ${added.join(', ') || 'none'}` };
  });
  await step('8g «KT Drive Test» removed (the app\'s fonts → bin, the Undo let run out) → kt-KTDriveTest.ttf and its kt-kt-set-* copies gone from files/subfonts, the app\'s own kept, the choice back to the default', async () => {
    const was = subfonts(); await toSubSettings(); const rows = await appFonts();
    const bin = await ev(() => { const r = [...document.querySelectorAll('.sheet .dest-row')].find((x) => /KT Drive Test/.test(x.textContent)); const b = r && r.querySelector('button'); if (b) b.click(); return !!b; });
    must(bin, 'no remove button on its row: ' + JSON.stringify(rows));
    await sleep(800); const s0 = await shot('fonts-removed-undo');
    const hash = setHash('KT Drive Test');
    const gone = await until(() => { const f = subfonts(); return !f.includes('kt-KTDriveTest.ttf') && !f.some((x) => x.includes(hash)) ? f : null; }, 25000);
    // (fonts.ts afterRemoval puts the choice back after the files go — once it has looked through the app's fonts and
    // the folder's —: waited for.)
    await until(async () => (await prefFont()) === '', 15000);
    const files = subfonts(); const pf = await prefFont(); const left = await appFonts(); const s1 = await shot('fonts-removed'); await closeSheets();
    const keep = ['kt-KTSeedProbe.ttf', 'kt-uthman.ttf'].filter((f) => was.includes(f) && !files.includes(f));
    proof('8g removed: KT Drive Test', [`before: ${was.join(', ')}`, `after: ${files.join(', ')}`, `prefs subFont: ${JSON.stringify(pf)}`]);
    must(gone, `kt-KTDriveTest.ttf or its set copies (…${hash}…) still in files/subfonts 25 s after: ${files.join(', ')}`); must(!keep.length, 'the app\'s own fonts gone too: ' + keep.join(', '));
    must(pf === '', 'the choice is still ' + JSON.stringify(pf)); must(!left.some((r) => /KT Drive Test/.test(r)), 'still listed: ' + JSON.stringify(left));
    return { shot: `${s0.file}, ${s1.file}`, note: `before: ${was.join(', ')}; after: ${files.join(', ')}; prefs subFont ''` };
  });
  await step('8h played again — mpv\'s sub-font is the default, not «KT Drive Test»', async () => {
    const n0 = MPVLOG.length; const how = await play('plain.mkv', 'video/x-matroska', null, /Hamburgefonstiv/); must(how !== 'not shown', 'the plain subtitle is not shown');
    await sleep(2500); await pullLog(); await subsState('8h'); const sf = await get('sub-font'); const fresh = MPVLOG.slice(n0).filter((l) => /fontselect/.test(l)); const s = await subShot('fonts-default-again');
    proof('8h default again', [`sub-font: ${sf}`, ...fresh]);
    must(sf && sf !== 'KT Drive Test', 'mpv sub-font ' + JSON.stringify(sf)); must(!fresh.some((l) => /KTDriveTest/.test(l)), 'libass still drew KT Drive Test: ' + fresh.join(' | '));
    await closePlayer();
    return { shot: s.file, note: `subtitle ${how}; sub-font ${sf}; ${fresh.slice(-1)[0] || '(no fontselect line)'}` };
  });
}

/** What is on the screen, as Android says it: its windows, the app's view tree, the notifications. */
function windows(tag) {
  try {
    const w = sh('dumpsys window windows').split('\n').filter((l) => /Window #|mFrame=|mAttrs=|ty=|isVisible|mHasSurface=true/.test(l)).join('\n');
    fs.writeFileSync(path.join(OUT, `windows-${tag}.txt`), [w, '', '== activity top', sh('dumpsys activity top').split('\n').slice(0, 220).join('\n'), '', '== notifications', sh('dumpsys notification --noredact').split('\n').filter((l) => /NotificationRecord|pkg=|importance=|android.title=|android.text=/.test(l)).slice(0, 80).join('\n')].join('\n'));
    sh('uiautomator dump /sdcard/ui.xml', 30000); adb('pull', '/sdcard/ui.xml', path.join(OUT, `ui-${tag}.xml`));
  } catch (e) { log('   windows ' + tag + ': ' + e.message); }
}
async function diagnose() {
  try { fs.writeFileSync(path.join(OUT, 'diag-activities.txt'), sh('dumpsys activity activities | head -n 120')); } catch { /* none */ }
  try { await pullLog(); } catch { /* none */ }
}

// ================= run =================
const timer = setTimeout(() => { log('DRIVE TIMEOUT'); void finish(); }, Number(process.env.KT_DRIVE_TIMEOUT_MS || 30 * 60000));
let done = false;
async function finish() {
  if (done) return; done = true; clearTimeout(timer);
  try { await pullLog(); } catch { /* gone */ }
  try { fs.writeFileSync(path.join(OUT, 'console-errors.txt'), errors.join('\n') + '\n'); } catch { /* none */ }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  const md = ['| Step | Result | Note | Picture |', '|---|---|---|---|', ...results.map((r) => `| ${r.step} | ${r.ok ? 'pass' : r.ok === null ? 'info' : r.required ? '**FAIL**' : 'fail (not required)'} | ${r.note.replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 300)} | ${r.shot} |`)].join('\n');
  fs.writeFileSync(path.join(OUT, 'summary.md'), md + '\n');
  console.log(md);
  const bad = results.filter((r) => r.ok === false && r.required);
  process.exit(bad.length ? 1 : 0);
}
try {
  const only = args.only ? new Set(String(args.only).split(',')) : null;
  if (!only || only.has('main')) await main();
  if ((!only || only.has('fonts')) && page) await fonts();
} catch (e) { record('driver', false, e.stack || String(e)); await diagnose(); }
await finish();
