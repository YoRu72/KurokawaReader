// PC mpv driven end to end in the REAL Windows app (the Tauri build, WebView2, the real libmpv-2.dll) — preflight.yml's
// «Windows drive» job (workflow_dispatch input windrive). The app is started with WebView2's remote debugging on and a
// fresh web profile, Playwright attaches over CDP, and the page is driven by its own state; the pictures are of the WHOLE
// desktop (mpv draws into a native child window under the web view — the page's own picture never has it), taken and
// measured by winhelp.ps1, which also moves and clicks the real mouse, places the window and changes the display.
//
//   node tests/drive/mpvwin.mjs --exe <dir>/kurokawa-tools.exe --media <test.mp4> [--ass <test.ass>] --out <dir>
//        [--phase main|fonts|pack|all] [--pack-exe <exe without a DLL beside it>] [--pack <dir with the mpv pack's .gz + .packpart.json>]
//        [--fonts <dir made by mkfonts.mjs: the font phase's fonts and media>] [--hevc <a 10-bit HEVC .mkv>: the video steps —
//        Files' thumbnail, Capture's clip tile, viewer and player, its editor's picture, a video background, all mpv's]
//   KT_PW_DIR: a folder whose node_modules has playwright-core. KT_DRIVE_WIPE=1: the app's data folders
//   (%APPDATA%\app.kurokawa.tools, %LOCALAPPDATA%\app.kurokawa.tools) removed before each start — CI only, never on a PC
//   whose data matters. Writes <out>/results.json, <out>/summary.md, the pictures, the app's and mpv's logs.
// Exit 1 when a required step failed.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1] && !all[i + 1].startsWith('--') ? all[i + 1] : '1']] : a), []));
const OUT = path.resolve(args.out || 'windrive-out'); fs.mkdirSync(OUT, { recursive: true });
const MEDIA = path.resolve(args.media || ''); const ASS = args.ass ? path.resolve(args.ass) : ''; const HEVC = args.hevc ? path.resolve(args.hevc) : '';
const PHASE = args.phase || 'all';
const require = createRequire(path.join(path.resolve(process.env.KT_PW_DIR || '.'), 'x.js'));
const { chromium } = require('playwright-core');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (s) => { console.log(s); fs.appendFileSync(path.join(OUT, 'drive.log'), s + '\n'); };

// ---- results ----
const results = [];
const record = (step, ok, note = '', shot = '', required = true) => { results.push({ step, ok, note: String(note).slice(0, 400), shot, required }); log(`${ok ? 'PASS' : ok === null ? 'INFO' : 'FAIL'} ${step}${note ? ' — ' + note : ''}${shot ? ' [' + shot + ']' : ''}`); };
async function step(name, fn, required = true) {
  try { const r = (await fn()) || {}; record(name, r.ok !== false, r.note || '', r.shot || '', required); return r; }
  catch (e) { record(name, false, e && e.message ? e.message.split('\n')[0] : String(e), '', required); return { ok: false, error: e }; }
}
const must = (c, what) => { if (!c) throw new Error(what); };

// ---- the PowerShell helper ----
const ps = spawn(fs.existsSync('C:\\Program Files\\PowerShell\\7\\pwsh.exe') ? 'pwsh' : 'powershell', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'winhelp.ps1')], { stdio: ['pipe', 'pipe', 'pipe'] });
let psBuf = ''; const psWait = [];
ps.stdout.on('data', (d) => { psBuf += d; let i; while ((i = psBuf.indexOf('\n')) >= 0) { const l = psBuf.slice(0, i).trim(); psBuf = psBuf.slice(i + 1); if (!l) continue; const w = psWait.shift(); if (w) w(l); } });
ps.stderr.on('data', (d) => log('   [winhelp] ' + String(d).trim()));
const win = (q) => new Promise((res, rej) => { const t = setTimeout(() => rej(new Error('winhelp timeout: ' + q.op)), 60000); psWait.push((l) => { clearTimeout(t); try { const j = JSON.parse(l); if (j.error) rej(new Error('winhelp ' + q.op + ': ' + j.error)); else res(j); } catch (e) { rej(new Error('winhelp answer: ' + l.slice(0, 200))); } }); ps.stdin.write(JSON.stringify(q) + '\n'); });

// ---- the app ----
let app = null; // { proc, browser, page, port, errors, n }
let launches = 0;
function wipe() {
  if (process.env.KT_DRIVE_WIPE !== '1') return;
  for (const base of [process.env.APPDATA, process.env.LOCALAPPDATA]) { if (!base) continue; const d = path.join(base, 'app.kurokawa.tools'); try { fs.rmSync(d, { recursive: true, force: true }); } catch (e) { log('   wipe ' + d + ': ' + e.message); } }
}
async function launch(exe, label, initScript) {
  launches++;
  const port = 9300 + launches;
  const udf = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-wv2-'));
  const logf = fs.openSync(path.join(OUT, `app-${launches}-${label}.log`), 'w');
  const env = { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, WEBVIEW2_USER_DATA_FOLDER: udf, RUST_BACKTRACE: '1' };
  const proc = spawn(exe, [], { env, cwd: path.dirname(exe), stdio: ['ignore', logf, logf] });
  proc.on('exit', (c) => log(`   app (${label}) exited ${c}`));
  let browser = null;
  for (let i = 0; i < 120 && !browser; i++) { try { browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`, { timeout: 5000 }); } catch { await sleep(500); } }
  if (!browser) {
    const d = await win({ op: 'diag' }).catch((e) => ({ error: e.message }));
    fs.writeFileSync(path.join(OUT, `diag-${launches}-${label}.json`), JSON.stringify(d, null, 1));
    await shot('no-cdp-' + label).catch(() => {});
    await win({ op: 'kill', pid: proc.pid }).catch(() => {});
    throw new Error(`no CDP endpoint on port ${port}; listening ${JSON.stringify(d.ports)}; web view processes ${(d.procs || []).length}`);
  }
  let page = null;
  for (let i = 0; i < 60 && !page; i++) { for (const c of browser.contexts()) for (const p of c.pages()) { if (/index\.html|tauri\.localhost|^tauri:/.test(p.url()) && !page) page = p; } if (!page) await sleep(500); }
  must(page, 'no app page among ' + browser.contexts().flatMap((c) => c.pages().map((p) => p.url())).join(', '));
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`.slice(0, 500)); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message || e).slice(0, 500)));
  if (initScript) { await page.context().addInitScript(initScript); await page.reload(); }
  app = { proc, browser, page, port, errors, n: launches, label };
  await page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail'), null, { timeout: 60000 });
  // (A fresh profile opens on the first-run card: pictured once, then Start.)
  await sleep(1500);
  if (await page.$('.fr-start')) { if (launches === 1) await shot('first-run').catch(() => {}); await page.click('.fr-start').catch(() => {}); await sleep(800); }
  await page.evaluate(() => localStorage.setItem('kt.firstrun.done', String(Date.now())));
  return app;
}
async function quit() {
  if (!app) return;
  fs.writeFileSync(path.join(OUT, `console-${app.n}-${app.label}.txt`), app.errors.join('\n') + '\n');
  try { await app.browser.close(); } catch { /* gone */ }
  await win({ op: 'kill', pid: app.proc.pid }).catch(() => {});
  await sleep(2000);
  // (mpv's own log: the shell writes it into its data folder, mpvwin/imp.rs.)
  const ml = path.join(process.env.APPDATA || '', 'app.kurokawa.tools', 'mpv.log');
  if (fs.existsSync(ml)) fs.copyFileSync(ml, path.join(OUT, `mpv-${app.n}-${app.label}.log`));
  app = null;
}
const ev = (fn, arg) => app.page.evaluate(fn, arg);
const get = (name) => ev(async (n) => { try { const r = await window.kurokawaTools.mpvGet({ name: n }); return r.value; } catch (e) { return 'ERR ' + e; } }, name);

// ---- geometry: the page's CSS pixels on the desktop ----
async function geom() {
  const w = await win({ op: 'windows', pid: app.proc.pid });
  const tops = w.tops || [];
  const top = tops.filter((t) => /Kurokawa Tools/.test(t.title)).sort((a, b) => b.client.w * b.client.h - a.client.w * a.client.h)[0] || tops[0];
  must(top, 'no window of the app');
  const kids = top.kids || [];
  const mpv = kids.find((k) => /^mpv/.test(k.cls) && k.visible) || kids.find((k) => /^mpv/.test(k.cls));
  const dpr = await ev(() => window.devicePixelRatio);
  return { screen: w.screen, top, mpv, kids, dpr };
}
const toScreen = (g, r) => ({ x: Math.round(g.top.client.x + r.left * g.dpr), y: Math.round(g.top.client.y + r.top * g.dpr), w: Math.round(r.width * g.dpr), h: Math.round(r.height * g.dpr) });
const cssRect = (sel) => ev((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height }; }, sel);
const inner = (r, f) => ({ x: Math.round(r.x + r.w * (1 - f) / 2), y: Math.round(r.y + r.h * (1 - f) / 2), w: Math.round(r.w * f), h: Math.round(r.h * f) });
let shotN = 0;
async function shot(name, regions) { shotN++; const f = path.join(OUT, `${String(shotN).padStart(2, '0')}-${name}.png`); const r = await win({ op: 'shot', file: f, regions: regions || {} }); return { file: path.basename(f), regions: r.regions || {} }; }
const diff = (a, b) => { if (!a || !b || !a.v || !b.v) return 0; let s = 0; for (let i = 0; i < a.v.length; i++) s += Math.abs(a.v[i] - b.v[i]); return s / a.v.length; };
const picture = (r) => !!r && (r.sd > 6 || r.colours > 12);
// (mpv's window on the page's video rectangle, in real pixels, within a few pixels.)
async function placeCheck() {
  const g = await geom(); const vr = await cssRect('.kt-mpv-video'); must(vr, 'no .kt-mpv-video'); must(g.mpv, 'no mpv child window (children: ' + g.kids.map((k) => k.cls).join(', ') + ')');
  const want = toScreen(g, vr); const got = g.mpv.rect;
  const off = Math.max(Math.abs(want.x - got.x), Math.abs(want.y - got.y), Math.abs(want.w - got.w), Math.abs(want.h - got.h));
  return { ok: off <= 3, g, want, got, off, note: `page video ${JSON.stringify(want)} vs mpv window ${JSON.stringify(got)} (dpr ${g.dpr}, window dpi ${g.top.dpi}, screen ${g.screen.w}x${g.screen.h})` };
}

// ---- the page ----
const dirOf = (p) => path.dirname(p); const nameOf = (p) => path.basename(p);
const fileSel = (p) => '.files-name[title="' + nameOf(p).replace(/"/g, '\\"') + '"]';
async function settings(extra) {
  await ev((x) => { localStorage.setItem('kr.lang', 'en'); const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.playerWith = 'app'; s.addons = Array.from(new Set((s.addons || []).concat('player'))); Object.assign(s, x); localStorage.setItem('kt.settings', JSON.stringify(s)); }, extra);
}
async function toFiles(reload = true, media = MEDIA) {
  await ev(([d, r]) => { location.hash = '#/files?p=' + encodeURIComponent(d); if (r) location.reload(); }, [dirOf(media), reload]);
  await sleep(1500);
  await app.page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail'), null, { timeout: 30000 });
  await app.page.waitForSelector(fileSel(media), { timeout: 30000 });
  await ev(() => { window.__packProg = []; if (window.kurokawaTools.onPackProgress) window.kurokawaTools.onPackProgress((p) => window.__packProg.push(p)); });
}
async function openVideo(media = MEDIA) {
  await ev(() => { window.__mpvEv = []; window.kurokawaTools.onMpv((e) => window.__mpvEv.push(e)); });
  await app.page.click(fileSel(media));
}
const mpvEvent = (name, ms) => app.page.waitForFunction((n) => document.documentElement.classList.contains('kt-mpv-on') && (window.__mpvEv || []).some((e) => e.event === n), name, { timeout: ms });
const sheets = () => ev(() => Array.from(document.querySelectorAll('.sheet, .get-card, [role=dialog]')).map((e) => e.textContent.replace(/\s+/g, ' ').trim().slice(0, 200)));
const toasts = () => ev(() => Array.from(document.querySelectorAll('.toast')).map((e) => e.textContent.trim()));
async function wakeAt(x, y) { await win({ op: 'move', x: x - 7, y: y - 5 }); await sleep(80); await win({ op: 'move', x, y }); }
async function closePlayer() { await ev(() => { const b = document.querySelector('.pcx-back'); if (b) b.click(); }); await sleep(2000); }

// ================= main: the DLL beside the program =================
async function main(exe) {
  wipe();
  await step('launch (WebView2 + CDP)', async () => { await launch(exe, 'main'); return { note: `pid ${app.proc.pid}, CDP ${app.port}, ${await app.page.url()}` }; });
  if (!app) return;
  const g0 = await geom().catch(() => null);
  if (g0) {
    await win({ op: 'front', hwnd: g0.top.hwnd }).catch(() => {});
    const r = g0.top.rect, sc = g0.screen;
    const wa = sc.work || { x: sc.x, y: sc.y, w: sc.w, h: sc.h - 40 };
    record('window fits the work area at first start', r.x >= wa.x && r.y >= wa.y && r.x + r.w <= wa.x + wa.w && r.y + r.h <= wa.y + wa.h, `window ${JSON.stringify(r)} in the work area ${JSON.stringify(wa)} of a ${sc.w}×${sc.h} screen`);
    // (Made to fit the work area, so the bottom bar is not under the taskbar.)
    await win({ op: 'place', hwnd: g0.top.hwnd, x: 0, y: 0, w: sc.w, h: sc.h - 48 }); await sleep(1500);
  }
  await step('home (desktop picture)', async () => ({ shot: (await shot('home')).file }), false);
  // (Its version marker read too: without it the first start's pack fetch would write the release's pack over this DLL.)
  await step('mpvAvailable (libmpv-2.dll beside the exe), its pack counted as here', async () => { const av = await ev(() => window.kurokawaTools.mpvAvailable()); const st = await ev(() => window.kurokawaTools.packStatus()); must(av && av.available, JSON.stringify(av)); must(st && st.mpv && st.mpv.version, 'packStatus.mpv ' + JSON.stringify(st && st.mpv)); return { note: `${JSON.stringify(av)}; packStatus.mpv ${JSON.stringify(st.mpv)}` }; });
  await settings({});
  await toFiles();
  let played = await step('open in mpv → first frame', async () => {
    await openVideo();
    await mpvEvent('restart', 30000);
    const t1 = Number(await get('time-pos')); await sleep(2000); const t2 = Number(await get('time-pos'));
    must(t2 > t1, `time did not advance: ${t1} → ${t2}`);
    return { note: `time-pos ${t1.toFixed(2)} → ${t2.toFixed(2)}; duration ${await get('duration')}` };
  });
  if (played.ok === false) { await shot('open-failed'); await quit(); return; }
  await step('engine facts (vo, hwdec, audio)', async () => {
    const f = {}; for (const n of ['current-vo', 'hwdec', 'hwdec-current', 'video-codec', 'current-ao', 'audio-device', 'aid', 'audio-codec-name', 'sub-font-provider', 'gpu-api', 'd3d11-adapter', 'display-hidpi-scale', 'mpv-version']) f[n] = await get(n);
    fs.writeFileSync(path.join(OUT, 'mpv-facts.json'), JSON.stringify(f, null, 1));
    return { ok: null, note: JSON.stringify(f) };
  }, false);
  // (The picture really there: the middle of the video's rectangle on the desktop is not one flat colour.)
  let shown = null;
  await step('playing, controls shown: picture visible under the page', async () => {
    const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video')); const pr = await cssRect('.pcx-play'); must(pr, 'no play button');
    const ctl = toScreen(g, { left: pr.left - 40, top: pr.top - 6, width: pr.width + 80, height: pr.height + 12 });
    await wakeAt(vr.x + vr.w / 2, vr.y + vr.h / 2); await sleep(350);
    const s = await shot('playing-controls', { centre: inner(vr, 0.4), controls: ctl });
    shown = { ctl, s };
    must(picture(s.regions.centre), 'the middle of the video is flat: ' + JSON.stringify({ ...s.regions.centre, v: undefined }));
    return { shot: s.file, note: `centre sd ${s.regions.centre.sd}, colours ${s.regions.centre.colours}` };
  });
  await step('controls hidden: the control region changes (drawn over the video)', async () => {
    must(shown, 'no shown picture');
    await sleep(3500);
    const idle = await ev(() => !!document.querySelector('.kt-player.idle, .idle'));
    const s = await shot('playing-controls-hidden', { controls: shown.ctl });
    const d = diff(shown.s.regions.controls, s.regions.controls);
    must(d > 4, `the control region did not change (mean diff ${d.toFixed(1)})`);
    return { shot: s.file, note: `mean diff ${d.toFixed(1)} (page idle class: ${idle})` };
  });
  await step('click on play/pause over the video toggles pause (real mouse)', async () => {
    const g = await geom(); const pr = await cssRect('.pcx-play'); const b = toScreen(g, pr); const x = b.x + b.w / 2, y = b.y + b.h / 2;
    const p0 = await get('pause');
    await wakeAt(x, y); await sleep(450);
    const c = await win({ op: 'click', x, y }); await sleep(900);
    const p1 = await get('pause');
    const s = await shot('clicked-pause');
    must(p0 === 'no' && p1 === 'yes', `pause ${p0} → ${p1} (window under the pointer: ${c.under && c.under.cls})`);
    await win({ op: 'click', x, y }); await sleep(900); const p2 = await get('pause');
    must(p2 === 'no', 'second click did not resume: ' + p2);
    return { shot: s.file, note: `pause no → yes → no; window under the pointer: ${c.under && c.under.cls}` };
  });
  await step('subtitle (ASS, Arabic + English, sub-font-provider)', async () => {
    must(ASS, 'no --ass');
    // (test.ass beside test.mp4: loaded with the video, as a reader's would be; added by hand only when it was not.)
    let side = false; for (let i = 0; i < 6 && !side; i++) { side = /Hello/.test((await get('sub-text')) || ''); if (!side) await sleep(500); }
    if (!side) { await ev((p) => document.querySelector('.kt-mpv-video')._mpv.addSub(p, 'test.ass'), ASS); await sleep(1800); }
    const txt = await get('sub-text'); const prov = await get('sub-font-provider');
    const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video'));
    await win({ op: 'move', x: vr.x + vr.w / 2, y: vr.y + 10 }); await sleep(2500);
    const s = await shot('subtitle', { lower: { x: vr.x + vr.w * 0.1, y: vr.y + vr.h * 0.75, w: vr.w * 0.8, h: vr.h * 0.22 } });
    must(/Hello/.test(txt || ''), 'sub-text ' + JSON.stringify(txt));
    // (One line: mpv draws it; the page's own subtitle boxes and styled canvas stay empty.)
    const pageSub = await ev(() => Array.from(document.querySelectorAll('.kt-subs')).map((e) => e.textContent.trim()).join(''));
    must(!pageSub, 'the page draws the subtitle too: ' + JSON.stringify(pageSub));
    return { shot: s.file, note: `${side ? 'the file beside the video, loaded with it' : 'added through the page'}; sub-text ${JSON.stringify(txt)}, provider ${prov}, fonts dir ${await get('sub-fonts-dir')}` };
  });
  await step('window resized (OS): mpv window follows the video rectangle', async () => {
    const g = await geom();
    await win({ op: 'place', hwnd: g.top.hwnd, x: 20, y: 20, w: Math.min(900, g.screen.w - 40), h: Math.min(600, g.screen.h - 60) });
    await sleep(2500);
    const c = await placeCheck(); const s = await shot('resized', { centre: inner(c.want, 0.4) });
    must(c.ok, c.note); must(picture(s.regions.centre), 'flat picture after resize');
    return { shot: s.file, note: c.note };
  });
  await step('fullscreen (key F): the window fills the screen, the picture stays', async () => {
    await app.page.keyboard.press('f'); await sleep(1500);
    const el = await ev(() => (document.fullscreenElement ? document.fullscreenElement.className : null));
    const c1 = await placeCheck(); const s1 = await shot('fullscreen-1s', { centre: inner(c1.want, 0.4) });
    await sleep(3500);
    const c = await placeCheck(); const s = await shot('fullscreen-5s', { centre: inner(c.want, 0.4) });
    const full = c.g.top.rect.w >= c.g.screen.w && c.g.top.rect.h >= c.g.screen.h;
    const mpvw = c.g.mpv ? { visible: c.g.mpv.visible, rect: c.g.mpv.rect } : null;
    await app.page.keyboard.press('f'); await sleep(2500);
    const c2 = await placeCheck(); const s2 = await shot('fullscreen-exited', { centre: inner(c2.want, 0.4) });
    const note = `fullscreenElement .${el}; window ${JSON.stringify(c.g.top.rect)}; mpv window ${JSON.stringify(mpvw)}; ${c.note}; centre sd ${s1.regions.centre.sd}/${s.regions.centre.sd} in full screen, ${s2.regions.centre.sd} after`;
    record('fullscreen detail', null, note, '', false);
    must(full, 'the window did not fill the screen');
    must(picture(s.regions.centre), 'the picture is flat (black) in full screen — ' + JSON.stringify({ ...s.regions.centre, v: undefined }));
    must(picture(s2.regions.centre), 'the picture is flat after leaving full screen');
    must(c.ok, c.note);
    return { shot: [s1.file, s.file, s2.file].join(', '), note };
  });
  await step('stats panel (Ctrl+I)', async () => {
    await app.page.keyboard.press('Control+KeyI'); await sleep(2500);
    const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video')); await wakeAt(vr.x + vr.w / 2, vr.y + vr.h / 2); await sleep(300);
    const rows = await ev(() => Array.from(document.querySelectorAll('.kt-stats-row')).map((r) => r.textContent));
    const s = await shot('stats');
    fs.writeFileSync(path.join(OUT, 'stats-rows.txt'), rows.join('\n'));
    await app.page.keyboard.press('Control+KeyI'); await sleep(300);
    must(rows.some((r) => /mpv/.test(r)) && rows.some((r) => /fps/.test(r)), 'rows: ' + JSON.stringify(rows));
    return { shot: s.file, note: rows.slice(0, 12).join(' | ') };
  });
  await step('save a frame (PNG on disk)', async () => {
    const r = await ev(() => window.kurokawaTools.mpvShot({ name: 'windrive-frame.png', subs: true }));
    must(r && r.path && fs.existsSync(r.path), 'no file: ' + JSON.stringify(r));
    const n = fs.statSync(r.path).size; fs.copyFileSync(r.path, path.join(OUT, 'saved-frame.png'));
    const s = await shot('after-save-frame');
    must(n > 1000, 'tiny file ' + n);
    return { shot: s.file + ', saved-frame.png', note: `${r.path} (${n} bytes)` };
  });
  await step('paused and seeked (Space, →)', async () => {
    await app.page.keyboard.press('Space'); await sleep(900);
    const p = await get('pause'); const t0 = Number(await get('time-pos'));
    await app.page.keyboard.press('ArrowRight'); await sleep(1500); const t1 = Number(await get('time-pos'));
    const s = await shot('paused-seeked');
    must(p === 'yes', 'not paused: ' + p); must(t1 > t0 + 1, `seek ${t0} → ${t1}`);
    await app.page.keyboard.press('Space'); await sleep(500);
    await ev(() => window.kurokawaTools.mpvCommand({ args: ['seek', '5', 'absolute'] })); await sleep(800);
    return { shot: s.file, note: `pause ${p}, time ${t0.toFixed(2)} → ${t1.toFixed(2)}` };
  });
  // (Picture in picture — mpvwin/pip.rs: the same mpv's window moved into the shell's floating window, always on top;
  // its picture there, then back on the page's rectangle.)
  // (Five rounds in and back: the move must hold every time, not only the first.)
  for (let round = 1; round <= 5; round++) await step(`picture in picture ${round}/5: the floating window shows the picture; back, the page's rectangle again`, async () => {
    const pics = round === 1 || round === 5;
    if (await ev(() => document.documentElement.classList.contains('kt-mpv-away'))) { await ev(() => document.querySelector('.kt-mpv-video')._mpv.pip(false)).catch(() => {}); await sleep(1500); }
    await ev(() => document.querySelector('.kt-mpv-video')._mpv.pip(true)); await sleep(2500);
    const w = await win({ op: 'windows', pid: app.proc.pid });
    const main = (await geom()).top;
    const pip = (w.tops || []).find((t) => t.hwnd !== main.hwnd && (t.kids || []).some((k) => /^mpv/.test(k.cls)));
    const plog = () => { try { return fs.readFileSync(path.join(OUT, `app-${app.n}-${app.label}.log`), 'utf8').split(/\r?\n/).filter((l) => /pip|mpv window/.test(l)).join(' / '); } catch { return ''; } };
    must(pip, 'no floating window with mpv in it (shell: ' + plog() + '): ' + JSON.stringify((w.tops || []).map((t) => ({ title: t.title, cls: t.cls, kids: (t.kids || []).map((k) => k.cls) }))));
    const mk = pip.kids.find((k) => /^mpv/.test(k.cls));
    const off = Math.max(Math.abs(mk.rect.w - pip.client.w), Math.abs(mk.rect.h - pip.client.h), Math.abs(mk.rect.x - pip.client.x), Math.abs(mk.rect.y - pip.client.y));
    const inMain = ((await geom()).kids || []).some((k) => /^mpv/.test(k.cls));
    const note1 = await ev(() => !!document.querySelector('.kt-pipnote'));
    await win({ op: 'move', x: pip.client.x + pip.client.w / 2, y: pip.client.y + pip.client.h / 2 }); await sleep(500);
    const s = await shot(`pip-${round}`, { pip: inner(mk.rect, 0.5) });
    must(!inMain, 'mpv\'s window still in the main window'); must(off <= 3, `mpv's window ${JSON.stringify(mk.rect)} vs the floating client ${JSON.stringify(pip.client)}`);
    must(note1, 'no card in the player'); must(picture(s.regions.pip), 'the floating picture is flat: ' + JSON.stringify({ ...s.regions.pip, v: undefined }));
    const t1 = Number(await get('time-pos'));
    await ev(() => document.querySelector('.kt-pipnote [data-act="pip-back"]').click()); await sleep(2500);
    const t2 = Number(await get('time-pos'));
    const c = await placeCheck(); const s2 = await shot(`pip-back-${round}`, { centre: inner(c.want, 0.4) });
    const gone = !((await win({ op: 'windows', pid: app.proc.pid })).tops || []).some((t) => t.hwnd === pip.hwnd);
    must(c.ok, c.note); must(picture(s2.regions.centre), 'flat picture after coming back'); must(gone, 'the floating window is still there'); must(t2 > t1, `time ${t1} → ${t2}: playback stopped`);
    if (!pics) { for (const f of [s.file, s2.file]) try { fs.rmSync(path.join(OUT, f)); } catch { /* kept */ } }
    return { shot: pics ? [s.file, s2.file].join(', ') : '', note: `floating ${JSON.stringify(pip.rect)} (dpi ${pip.dpi}), mpv ${JSON.stringify(mk.rect)}; back: ${c.note}; time ${t1.toFixed(2)} → ${t2.toFixed(2)}` };
  });
  // (Whatever the rounds did, the picture is on the page's rectangle afterwards — a refused or failed entry included.)
  await step('after picture in picture: mpv\'s window on the page\'s rectangle', async () => {
    if (await ev(() => document.documentElement.classList.contains('kt-mpv-away'))) { await ev(() => document.querySelector('.kt-mpv-video')._mpv.pip(false)).catch(() => {}); await sleep(2000); }
    const c = await placeCheck(); must(c.ok, c.note); return { note: c.note };
  });
  await display();
  await step('close → mpv let go', async () => {
    await closePlayer();
    const on = await ev(() => document.documentElement.classList.contains('kt-mpv-on')); const t = await get('time-pos'); const g = await geom();
    const s = await shot('closed');
    must(!on && t === null, `kt-mpv-on ${on}, time-pos ${t}`);
    return { shot: s.file, note: `mpv child window after close: ${g.mpv ? JSON.stringify({ visible: g.mpv.visible, rect: g.mpv.rect }) : 'none'}` };
  });
  for (let i = 1; i <= 3; i++) {
    await step(`reopen ${i} → first frame`, async () => {
      await toFiles(); await openVideo(); await mpvEvent('restart', 30000); await sleep(1200);
      const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video')); await wakeAt(vr.x + vr.w / 2, vr.y + vr.h / 2); await sleep(300);
      const s = await shot(`reopen-${i}`, { centre: inner(vr, 0.4) });
      const t = Number(await get('time-pos'));
      must(picture(s.regions.centre), 'flat picture'); must(t >= 0, 'time-pos ' + t);
      await closePlayer();
      return { shot: s.file, note: `time-pos ${t}` };
    });
  }
  // (The separate window — imp.rs Host::Separate: mpv's own window on a screen (here the only one, Automatic), set to
  // that screen's real pixels; the page stays opaque as its remote; Back closes it.)
  await step('separate window: mpv\'s own window covers the screen\'s real pixels with the picture; the page a remote; Back closes it', async () => {
    await ev(() => { const p = JSON.parse(localStorage.getItem('kt.player') || '{}'); p.mpvSeparate = true; p.mpvMonitor = ''; localStorage.setItem('kt.player', JSON.stringify(p)); });
    await toFiles(); await openVideo();
    await app.page.waitForFunction(() => (window.__mpvEv || []).some((e) => e.event === 'restart'), null, { timeout: 30000 }); await sleep(2500);
    const w = await win({ op: 'windows', pid: app.proc.pid });
    const own = (w.tops || []).find((t) => /^mpv/.test(t.cls));
    const page = await ev(() => ({ on: document.documentElement.classList.contains('kt-mpv-on'), note: !!document.querySelector('.kt-sepnote') }));
    must(own, 'no window of mpv\'s own: ' + JSON.stringify((w.tops || []).map((t) => ({ title: t.title, cls: t.cls, rect: t.rect }))));
    const sc = w.screen; const off = Math.max(Math.abs(own.rect.x - sc.x), Math.abs(own.rect.y - sc.y), Math.abs(own.rect.w - sc.w), Math.abs(own.rect.h - sc.h));
    const s = await shot('separate-window', { centre: inner(own.rect, 0.4) });
    const t1 = Number(await get('time-pos')); await sleep(1500); const t2 = Number(await get('time-pos'));
    await closePlayer(); await sleep(800);
    const gone = !((await win({ op: 'windows', pid: app.proc.pid })).tops || []).some((t) => /^mpv/.test(t.cls));
    await ev(() => { const p = JSON.parse(localStorage.getItem('kt.player') || '{}'); p.mpvSeparate = false; localStorage.setItem('kt.player', JSON.stringify(p)); });
    must(off <= 2, `mpv's window ${JSON.stringify(own.rect)} vs the screen ${JSON.stringify(sc)}`); must(picture(s.regions.centre), 'flat picture in the separate window');
    must(!page.on && page.note, `the page: kt-mpv-on ${page.on}, card ${page.note}`); must(t2 > t1, `time ${t1} → ${t2}`); must(gone, 'mpv\'s window still there after Back');
    return { shot: s.file, note: `window ${JSON.stringify(own.rect)} (dpi ${own.dpi}) on a ${sc.w}×${sc.h} screen; time ${t1.toFixed(2)} → ${t2.toFixed(2)}` };
  });
  if (HEVC) await videoSteps();
  await quit();
}

// ================= video beyond the player: mpv only, never the web view's <video> =================
// (A 10-bit HEVC Matroska file — WebView2's own decoder plays neither —: Files' thumbnail, Capture's clip tile and
// viewer and its play in the player, Capture's editor picture over the page and its scrubbing, a video background under
// the page. Each step also proves no <video> element is on the page.)
/** An <img>'s pixels measured in the page (as winhelp measures the desktop's): its size, spread and colours. `sel`: its
 *  selector, or { thumb: a path } for the picture of Files' row of that file. */
const imgStats = (sel) => ev(async (want) => {
  const im = typeof want === 'string' ? document.querySelector(want) : [...document.querySelectorAll('[data-thumb]')].find((x) => x.dataset.thumb === want.thumb)?.querySelector('img'); if (!im) return null;
  for (let i = 0; i < 50 && !(im.complete && im.naturalWidth); i++) await new Promise((r) => setTimeout(r, 200));
  if (!im.naturalWidth) return { src: (im.getAttribute('src') || '').slice(0, 40), w: 0 };
  const c = document.createElement('canvas'); const w = c.width = Math.min(160, im.naturalWidth); const h = c.height = Math.max(1, Math.round(w * im.naturalHeight / im.naturalWidth));
  const g = c.getContext('2d'); g.drawImage(im, 0, 0, w, h); const d = g.getImageData(0, 0, w, h).data; let s = 0, q = 0, n = 0; const cols = new Set();
  for (let i = 0; i < d.length; i += 4) { const y = (d[i] + d[i + 1] + d[i + 2]) / 3; s += y; q += y * y; n++; cols.add(((d[i] >> 4) << 8) | ((d[i + 1] >> 4) << 4) | (d[i + 2] >> 4)); }
  const m = s / n; return { src: im.src.slice(0, 23), w: im.naturalWidth, h: im.naturalHeight, mean: +m.toFixed(1), sd: +Math.sqrt(Math.max(0, q / n - m * m)).toFixed(1), colours: cols.size };
}, sel);
const noVideo = () => ev(() => document.querySelectorAll('video').length);
const flat = (st) => !st || !st.w || !(st.sd > 6 || st.colours > 12);
async function videoSteps() {
  await step('Files: the HEVC MKV\'s thumbnail is mpv\'s frame — a picture, no <video>', async () => {
    await toFiles(true, HEVC);
    await app.page.waitForFunction((p) => { const e = [...document.querySelectorAll('[data-thumb]')].find((x) => x.dataset.thumb === p); return !!e && !!e.querySelector('img'); }, HEVC, { timeout: 40000 });
    const st = await imgStats({ thumb: HEVC });
    const r = await ev((p) => { const e = [...document.querySelectorAll('[data-thumb]')].find((x) => x.dataset.thumb === p); const b = e.getBoundingClientRect(); return { left: b.left, top: b.top, width: b.width, height: b.height }; }, HEVC);
    const g = await geom(); const s = await shot('files-hevc-thumb', { thumb: inner(toScreen(g, r), 0.8) }); const v = await noVideo();
    must(/^data:image\/jpeg/.test(st && st.src || ''), 'not mpv\'s still: ' + JSON.stringify(st)); must(!flat(st), 'a flat thumbnail: ' + JSON.stringify(st)); must(v === 0, `${v} <video> on the page`);
    return { shot: s.file, note: `thumbnail ${JSON.stringify(st)}; on the desktop sd ${s.regions.thumb.sd}, colours ${s.regions.thumb.colours}` };
  });
  // (Capture's library made of the file: one episode, one clip of it — as an export leaves them.)
  await ev(([p, dir]) => { const now = Date.now(); const ep = { id: 'drive-hevc', src: p, name: 'test-hevc.mkv', size: 0, mtime: 0, addedAt: now, state: 'saved', batches: [{ id: 'b1', dir, at: now, items: [{ kind: 'clip', path: p, name: 'test-hevc.mkv', t: 2, end: 12, at: now }] }] };
    localStorage.setItem('kt.capture.lib', JSON.stringify({ v: 1, episodes: [ep] })); localStorage.setItem('kt.capture.edep', 'drive-hevc'); location.hash = '#/capture'; location.reload(); }, [HEVC, dirOf(HEVC)]);
  await sleep(1500); await app.page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail'), null, { timeout: 30000 });
  await step('Capture: a clip\'s tile is mpv\'s still; its viewer the still with Play; Play plays it in mpv', async () => {
    await app.page.waitForSelector('.cap-tabs [data-tab="gallery"]', { timeout: 30000 }); await app.page.click('.cap-tabs [data-tab="gallery"]');
    await app.page.waitForSelector('.cap-rtile[data-kind="clip"] img[data-still][src^="data:"]', { timeout: 40000 });
    const st = await imgStats('.cap-rtile[data-kind="clip"] img[data-still]');
    const g = await geom(); const s0 = await shot('capture-clip-tile', { tile: inner(toScreen(g, await cssRect('.cap-rtile[data-kind="clip"]')), 0.8) });
    const v0 = await noVideo();
    await app.page.click('.cap-rtile[data-kind="clip"]'); await app.page.waitForSelector('.cap-viewer .cap-view-play:not([hidden])', { timeout: 20000 });
    await app.page.waitForFunction(() => /^data:/.test(document.querySelector('.cap-viewer .cap-view-img')?.getAttribute('src') || ''), null, { timeout: 30000 });
    const sv = await imgStats('.cap-viewer .cap-view-img'); const v1 = await noVideo();
    const s1 = await shot('capture-clip-viewer');
    await ev(() => { window.__mpvEv = []; window.kurokawaTools.onMpv((e) => window.__mpvEv.push(e)); });
    await app.page.click('.cap-viewer .cap-view-play'); await mpvEvent('restart', 30000);
    const t1 = Number(await get('time-pos')); await sleep(2000); const t2 = Number(await get('time-pos')); const codec = await get('video-codec');
    const g2 = await geom(); const vr = toScreen(g2, await cssRect('.kt-mpv-video')); await wakeAt(vr.x + vr.w / 2, vr.y + vr.h / 2); await sleep(300);
    const s2 = await shot('capture-clip-playing', { centre: inner(vr, 0.4) }); const v2 = await noVideo();
    await closePlayer(); await ev(() => { const b = document.querySelector('.cap-viewer .cap-view-head button[aria-label="Close"]'); if (b) b.click(); }); await sleep(800);
    must(!flat(st), 'the tile is flat: ' + JSON.stringify(st)); must(!flat(sv), 'the viewer\'s still is flat: ' + JSON.stringify(sv));
    must(v0 + v1 + v2 === 0, `<video> on the page: tile ${v0}, viewer ${v1}, playing ${v2}`); must(t2 > t1, `time ${t1} → ${t2}`); must(picture(s2.regions.centre), 'the clip plays flat');
    return { shot: [s0.file, s1.file, s2.file].join(', '), note: `tile ${JSON.stringify(st)}; viewer ${JSON.stringify(sv)}; played by mpv (${codec}): time ${t1.toFixed(2)} → ${t2.toFixed(2)}` };
  });
  await step('Capture editor: the picture is mpv\'s window over the page on the viewer\'s box; it scrubs', async () => {
    await app.page.click('.cap-tabs [data-tab="editor"]');
    await app.page.waitForSelector('.cap-ed-screen .kt-mpv-video', { timeout: 40000 });
    let g = null; for (let i = 0; i < 40; i++) { g = await geom(); if (g.mpv && g.mpv.visible) break; await sleep(500); }
    must(g && g.mpv && g.mpv.visible, 'no mpv window shown: ' + JSON.stringify(g && g.kids.map((k) => [k.cls, k.visible, k.rect])));
    await sleep(1500); g = await geom();
    const box = toScreen(g, await cssRect('.cap-ed-screen .kt-mpv-video')); const got = g.mpv.rect;
    const off = Math.max(Math.abs(box.x - got.x), Math.abs(box.y - got.y), Math.abs(box.w - got.w), Math.abs(box.h - got.h));
    const t0 = Number(await get('time-pos'));
    const s0 = await shot('editor-mpv', { pic: inner(box, 0.6) });
    await app.page.click('.cap-ed-transport [data-act="f10"]'); await sleep(2000);
    const t1 = Number(await get('time-pos')); const s1 = await shot('editor-scrubbed', { pic: inner(box, 0.6) });
    const d = diff(s0.regions.pic, s1.regions.pic); const v = await noVideo();
    must(off <= 3, `the box ${JSON.stringify(box)} vs mpv's window ${JSON.stringify(got)}`); must(picture(s0.regions.pic), 'flat picture in the editor: ' + JSON.stringify({ ...s0.regions.pic, v: undefined }));
    must(t1 >= t0 + 9, `scrub ${t0} → ${t1}`); must(d > 2, `the picture did not change on the scrub (mean diff ${d.toFixed(1)})`); must(v === 0, `${v} <video> on the page`);
    return { shot: [s0.file, s1.file].join(', '), note: `box ${JSON.stringify(box)}, mpv ${JSON.stringify(got)}; time ${t0.toFixed(2)} → ${t1.toFixed(2)}, mean diff ${d.toFixed(1)}` };
  });
  await step('video background: the HEVC MKV added, played by mpv under the page (no <video>)', async () => {
    // (The editor left first: its mpv let go.)
    await ev(() => { location.hash = '#/files'; }); await sleep(1500);
    await ev((d) => { localStorage.setItem('kt.anim.perf', '1'); localStorage.removeItem('kt.capture.lib'); const s = JSON.parse(localStorage.getItem('kt.settings') || '{}'); s.animBg = 'drift'; localStorage.setItem('kt.settings', JSON.stringify(s)); location.hash = '#/files?p=' + encodeURIComponent(d); location.reload(); }, dirOf(HEVC));
    await sleep(1500); await app.page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail') && !!window.__ktAnimPerf, null, { timeout: 30000 });
    const id = await ev(async (p) => { const u = await window.kurokawaTools.fileUrl(p); const b = await (await fetch(u)).blob(); const { lib, set } = await window.__ktAnimPerf.bglib(); const it = await lib.addFile(b, 'Drive HEVC'); set({ animBg: 'scene:user:' + it.id }); return it.id; }, HEVC);
    await app.page.waitForFunction(() => { const r = window.__ktAnimPerf(); return r && r.scene && r.scene.kind === 'mpv' && r.scene.playing === true; }, null, { timeout: 40000 });
    await sleep(3000);
    const g = await geom(); const c = g.top.client; const nav = await cssRect('.nav-rail');
    const area = { x: c.x + Math.round(((nav ? nav.left + nav.width : 0) + 24) * g.dpr), y: c.y + Math.round(c.h * 0.7), w: Math.round(c.w - ((nav ? nav.left + nav.width : 0) + 48) * g.dpr), h: Math.round(c.h * 0.2) };
    const s0 = await shot('background-video', { area }); await sleep(1500); const s1 = await shot('background-video-later', { area });
    const d = diff(s0.regions.area, s1.regions.area); const v = await noVideo(); const on = await ev(() => document.documentElement.classList.contains('kt-mpv-bg'));
    const bg = (g.kids || []).filter((k) => /^mpv/.test(k.cls)).map((k) => ({ title: k.title, visible: k.visible, rect: k.rect }));
    const stats = await ev(() => window.__ktAnimPerf().scene);
    await ev(async () => { (await window.__ktAnimPerf.bglib()).set({ animBg: 'off' }); localStorage.removeItem('kt.anim.perf'); });
    await sleep(1500);
    must(bg.some((k) => k.visible && k.title === 'Kurokawa Tools background'), 'no mpv window for the background: ' + JSON.stringify(bg)); must(!bg.some((k) => k.visible && k.title !== 'Kurokawa Tools background'), 'another mpv window left shown: ' + JSON.stringify(bg)); must(on, 'the page is not clear over it (html.kt-mpv-bg)');
    must(picture(s0.regions.area), 'the background is flat: ' + JSON.stringify({ ...s0.regions.area, v: undefined })); must(d > 1, `the background does not move (mean diff ${d.toFixed(1)})`); must(v === 0, `${v} <video> on the page`);
    return { shot: [s0.file, s1.file].join(', '), note: `entry ${id}; windows ${JSON.stringify(bg)}; mean diff ${d.toFixed(1)}; run ${JSON.stringify(stats)}` };
  });
}

// ---- the display: resolution changed while playing, scaling at 150 % ----
async function display() {
  if (args['no-display']) return;
  let modes = null;
  await step('display modes', async () => { modes = await win({ op: 'modes' }); return { ok: null, note: `current ${modes.current}; modes ${modes.modes.filter((m) => /@32$/.test(m)).join(' ')}` }; }, false);
  if (!modes) return;
  const [cw, ch] = modes.current.split('x').map(Number);
  const pick = ['1920x1080', '1600x900', '1280x1024', '1280x800', '1280x720', '1024x768'].find((m) => m !== modes.current && modes.modes.some((x) => x.startsWith(m + '@')));
  if (pick) {
    await step(`resolution change while playing (${modes.current} → ${pick})`, async () => {
      const [w, h] = pick.split('x').map(Number); const r = await win({ op: 'res', w, h }); must(r.code === 0, 'ChangeDisplaySettings ' + r.code);
      await sleep(3500);
      const c = await placeCheck(); const s = await shot('resolution-' + pick, { centre: inner(c.want, 0.4) });
      must(c.ok, c.note); must(picture(s.regions.centre), 'flat picture');
      return { shot: s.file, note: c.note };
    }, false);
  } else record('resolution change while playing', null, 'no other mode offered: ' + modes.modes.join(' '), '', false);
  // (Each step a few moves and sizes of the main window at once, each answered by mpv sizing its child to the whole
  // client area — win.rs install_hold_hook: the child must end on the page's rectangle every time.)
  await step('display scaling 125 / 150 / 175 % while playing (SPI_SETLOGICALDPIOVERRIDE)', async () => {
    const before = (await geom()).top.dpi; const seen = []; let file = ''; let bad = '';
    try {
      for (const steps of [1, 2, 3]) {
        await win({ op: 'scale', steps }); await sleep(3500);
        const c = (await until(async () => { const r = await placeCheck(); return r.ok ? r : null; }, 3000)) || (await placeCheck());
        const dpi = c.g.top.dpi; seen.push(`${dpi}: ${c.ok ? 'ok' : 'OFF ' + c.off}`);
        if (dpi === 144) { const s = await shot('scale-' + dpi, { centre: inner(c.want, 0.4) }); file = s.file; if (!picture(s.regions.centre)) bad ||= `flat picture at dpi ${dpi}`; }
        if (!c.ok) bad ||= `dpi ${dpi}: ${c.note}; client ${JSON.stringify(c.g.top.client)}`;
      }
    } finally { await win({ op: 'scale', steps: 0 }).catch(() => {}); await sleep(2500); }
    must(seen.some((x) => x.startsWith('144:')), `the window's dpi never reached 144 from ${before} (${seen.join(', ')}; no live scaling on this machine?)`);
    must(!bad, bad);
    return { shot: file, note: `window dpi ${before} → ${seen.join(', ')}` };
  });
  if (pick) { await win({ op: 'res', w: cw, h: ch }).catch(() => {}); await sleep(2500); }
}

// ================= fonts: subtitle fonts end to end, mpv's own log as the proof =================
// (The fonts and media are made on the runner — mkfonts.mjs —: copies of Windows' own fonts renamed to families no machine
// has, so a line drawn in one can only come from where the test put it. libass says which face it took for each name —
// «fontselect: (family, weight, italic) -> file or PostScript name, index, PostScript name» — in mpv's log, which the shell
// writes to the app's data folder and which each new player starts afresh: read while that player is open.)
const MPVFONTS = path.join(os.tmpdir(), 'kurokawa-clip', 'mpvfonts');
/** The default subtitle family on a fresh runner (fontResolve.ts UTHMAN_SUB_FONT: Uthman, its Latin from the app's set). */
const DEFAULT_FAM = 'KFGQPC Uthman Taha Naskh';
/** The paused moment every pixel proof is taken at. */
const PIX_T = 5;
const mpvLogNow = () => { try { return fs.readFileSync(path.join(process.env.APPDATA || '', 'app.kurokawa.tools', 'mpv.log'), 'utf8'); } catch { return ''; } };
const mpvFontFiles = () => { try { return fs.readdirSync(MPVFONTS).sort(); } catch { return []; } };
const psOf = (fam) => fam.replace(/[^A-Za-z0-9]/g, '');
const selectLines = (log, fam) => log.split(/\r?\n/).filter((l) => l.includes(`fontselect: (${fam},`));
const proof = (title, lines) => fs.appendFileSync(path.join(OUT, 'fonts-proof.txt'), `== ${title}\n${lines.join('\n')}\n\n`);
async function until(fn, ms, every = 500) { const t0 = Date.now(); for (;;) { const v = await fn(); if (v || Date.now() - t0 > ms) return v; await sleep(every); } }
/** (fontSet.ts setFileName) The hash in the names of a family's font-set copies. */
const setHash = (fam) => { let h = 0x811c9dc5; for (let i = 0; i < fam.length; i++) h = Math.imul(h ^ fam.charCodeAt(i), 0x01000193) >>> 0; return h.toString(16).padStart(8, '0'); };

async function fontsPhase(exe, dir) {
  const F = (n) => path.join(dir, n); const prefFont = () => ev(() => JSON.parse(localStorage.getItem('kt.player') || '{}').subFont ?? '');
  // (Every toast the page shows, kept: some last two seconds.)
  const watchToasts = () => ev(() => { if (window.__toastObs) return; window.__toasts = []; window.__toastObs = new MutationObserver((ms) => { for (const m of ms) for (const n of m.addedNodes) { if (n.nodeType !== 1) continue; for (const e of n.matches('.toast') ? [n] : [...n.querySelectorAll('.toast')]) window.__toasts.push(e.textContent.trim()); } }); window.__toastObs.observe(document.body, { childList: true, subtree: true }); });
  const takeToasts = () => ev(() => { const t = window.__toasts || []; window.__toasts = []; return t; });
  const clickText = (scope, re) => ev(([s, src]) => { const b = [...document.querySelectorAll(s)].find((e) => new RegExp(src).test(e.textContent.trim())); if (b) b.click(); return !!b; }, [scope, re.source]);
  const toSubSettings = async (reload = false) => {
    await ev((r) => { location.hash = '#/settings/player/subtitles'; if (r) location.reload(); }, reload); await sleep(1500);
    await app.page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail'), null, { timeout: 30000 });
    await app.page.waitForSelector('[data-row="fontdir"] .kt-fontdir button', { timeout: 30000 }); await watchToasts();
  };
  const addFile = async (file) => {
    await takeToasts();
    const inp = (await app.page.$('[data-row="fontdir"] + input[type=file]')) || (await app.page.$('input[type=file][accept*=".woff2"]')); must(inp, 'no «Add font files…» input on the page');
    await inp.setInputFiles({ name: path.basename(file), mimeType: 'font/ttf', buffer: fs.readFileSync(file) });
    await until(async () => (await ev(() => (window.__toasts || []).length)) > 0, 10000); await sleep(700);
    return takeToasts();
  };
  const appFonts = async () => {
    must(await clickText('[data-row="fontdir"] button', /^The app's fonts$/), 'no «The app\'s fonts» button');
    await app.page.waitForSelector('.sheet .dest-row, .sheet .empty', { timeout: 10000 }); await sleep(600);
    return ev(() => [...document.querySelectorAll('.sheet .dest-row')].map((r) => r.textContent.replace(/\s+/g, ' ').trim()));
  };
  const closeSheets = async () => { await app.page.keyboard.press('Escape').catch(() => {}); await sleep(400); await ev(() => document.querySelectorAll('.sheet, .sheet-scrim').forEach((x) => (x.__close ? x.__close() : x.remove()))); await sleep(300); };
  // (A file opened from the Files page; its subtitle beside it, loaded with it — else chosen in the subtitles panel as a
  // reader would, and only as the last resort added by hand.) How it came, for the note.
  const play = async (media, sub, want) => {
    await toFiles(false, media); await openVideo(media); await mpvEvent('restart', 30000);
    const has = async () => want.test((await get('sub-text')) || '');
    if (await until(has, 5000)) return 'loaded with the video';
    await ev(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); await sleep(1200);
    await ev(() => { document.querySelector('.pcx-sp-all')?.click(); }); await sleep(500);
    const picked = await ev(() => { const b = [...document.querySelectorAll('.pcx-subpanel .pcx-sp-pick[aria-pressed="false"]')][0]; if (b) b.click(); return b ? b.textContent.trim() : null; });
    await sleep(500); await app.page.keyboard.press('Escape').catch(() => {});
    if (picked && (await until(has, 5000))) return `chosen in the subtitles panel («${picked}»)`;
    if (!sub) return 'not shown';
    await ev((p) => document.querySelector('.kt-mpv-video')._mpv.addSub(p, p.split(/[\\/]/).pop()), sub);
    return (await until(has, 5000)) ? 'added by hand (mpv sub-add)' : 'not shown';
  };
  const subShot = async (name) => {
    const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video'));
    await win({ op: 'move', x: vr.x + vr.w / 2, y: vr.y + 10 }); await sleep(2500);
    return shot(name, { lower: { x: vr.x + vr.w * 0.05, y: vr.y + vr.h * 0.7, w: vr.w * 0.9, h: vr.h * 0.28 } });
  };
  // (libass's choice for `fam`, waited for: the line whose PostScript name is the test font's.)
  const drawnIn = async (fam) => { const ps = psOf(fam); const ok = await until(() => selectLines(mpvLogNow(), fam).some((l) => l.includes(ps)), 15000); const lines = selectLines(mpvLogNow(), fam); return { ok: !!ok, lines, ps }; };
  const keepLog = (tag) => fs.writeFileSync(path.join(OUT, `mpv-fonts-${tag}.log`), mpvLogNow());
  // (Pixel proof, fontpix.mjs: mpv's own screenshot of the paused frame at PIX_T with and without the subtitle — its
  // ink —, against libass drawing the same subtitle on the same frame here, from a copy of mpv's fonts folder as it is
  // now: once in the font the step is about (`fam`), once in the other font (`alt`: the default, or for 5b the removed
  // one). A plain subtitle is drawn with mpv's own sub-* settings as its style; a styled one with its own styles.)
  const pixelStep = (name, tag, o) => step(name, async () => {
    const PX = await import('./fontpix.mjs'); const dirP = path.join(OUT, 'pixels'); fs.mkdirSync(dirP, { recursive: true });
    await ev(() => window.kurokawaTools.mpvSet({ name: 'pause', value: 'yes' })); await ev((t) => window.kurokawaTools.mpvCommand({ args: ['seek', String(t), 'absolute+exact'] }), PIX_T); await sleep(2000);
    const tp = Number(await get('time-pos')); const w = Number(await get('width')), h = Number(await get('height')); must(w > 0 && h > 0, `video size ${w}x${h}`);
    const sh = async (label) => { const r = await ev((n) => window.kurokawaTools.mpvShot({ name: n, subs: true }), `kt-pix-${tag}-${label}.png`); must(r && r.path && fs.existsSync(r.path), 'mpvShot ' + JSON.stringify(r)); const to = path.join(dirP, `${tag}-mpv-${label}.png`); fs.copyFileSync(r.path, to); return to; };
    // (Both in mpv's «subtitles» mode — the same conversion of the frame —, the second with the subtitle hidden.)
    const withP = await sh('with'); await ev(() => window.kurokawaTools.mpvSet({ name: 'sub-visibility', value: 'no' })); await sleep(800);
    const withoutP = await sh('without');
    await ev(() => window.kurokawaTools.mpvSet({ name: 'sub-visibility', value: 'yes' }));
    const snap = fs.mkdtempSync(path.join(os.tmpdir(), `kt-pixfonts-${tag}-`)); for (const f of mpvFontFiles()) fs.copyFileSync(path.join(MPVFONTS, f), path.join(snap, f));
    let style = () => '';
    if (o.plain) {
      const P = {}; for (const n of ['sub-font-size', 'sub-bold', 'sub-outline-size', 'sub-border-size', 'sub-shadow-offset', 'sub-spacing']) P[n] = await get(n);
      const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0); const bord = Number.isFinite(Number(P['sub-outline-size'])) ? num(P['sub-outline-size']) : num(P['sub-border-size']);
      style = (fam) => `FontName=${fam},Fontsize=${num(P['sub-font-size']) || 32},Bold=${P['sub-bold'] === 'yes' ? -1 : 0},Outline=${bord},Shadow=${num(P['sub-shadow-offset'])},Spacing=${num(P['sub-spacing'])}`;
      fs.writeFileSync(path.join(dirP, `${tag}-mpv-sub-props.json`), JSON.stringify(P));
    }
    const seen = PX.signature(PX.ink(PX.raw(withP, w, h), PX.raw(withoutP, w, h), w, h), w, h); must(seen, 'no subtitle ink in mpv\'s screenshot');
    const ref = (fam, own, extra = []) => { const r = PX.reference({ video: o.video, sub: o.sub, t: tp, w, h, fontsDir: snap, style: o.plain ? style(fam) : own ? '' : `FontName=${fam}`, work: path.join(os.tmpdir(), `kt-pix-${tag}-${own ? 'own' : 'alt'}`), extraFonts: extra }); const sg = PX.signature(PX.ink(r.with, r.without, w, h), w, h); return { sg, png: r.png }; };
    const own = ref(o.fam, true); const alt = ref(o.alt, false, o.altFonts || []); must(own.sg && alt.sg, 'a reference drew nothing');
    PX.crop(withP, seen.box, path.join(dirP, `${tag}-seen.png`)); PX.crop(own.png, own.sg.box, path.join(dirP, `${tag}-ref-${psOf(o.fam)}.png`)); PX.crop(alt.png, alt.sg.box, path.join(dirP, `${tag}-ref-${psOf(o.alt)}.png`));
    const dOwn = PX.distance(seen, own.sg), dAlt = PX.distance(seen, alt.sg); const v = PX.verdict(dOwn, dAlt);
    const nums = { tag, t: tp, fam: o.fam, alt: o.alt, box: seen.box, ar: { seen: +seen.ar.toFixed(3), own: +own.sg.ar.toFixed(3), alt: +alt.sg.ar.toFixed(3) }, own: { d: +dOwn.d.toFixed(3), ar: +dOwn.ar.toFixed(3), col: +dOwn.col.toFixed(3), row: +dOwn.row.toFixed(3) }, alt: { d: +dAlt.d.toFixed(3), ar: +dAlt.ar.toFixed(3), col: +dAlt.col.toFixed(3), row: +dAlt.row.toFixed(3) }, ...v };
    fs.appendFileSync(path.join(dirP, 'pixels.jsonl'), JSON.stringify(nums) + '\n'); fs.rmSync(snap, { recursive: true, force: true });
    const note = `t ${tp}; box ${seen.box.w}x${seen.box.h}; vs «${o.fam}» d ${nums.own.d} (ratio ${nums.own.ar}); vs «${o.alt}» d ${nums.alt.d} (ratio ${nums.alt.ar})`;
    must(v.close, 'not close to its own reference: ' + note); must(v.away, 'not clearly apart from the other font\'s: ' + note);
    return { shot: `pixels/${tag}-seen.png`, note };
  });

  // (The test copy's «carried» font removed from mpv's folder first, so the start's seeding is seen.)
  for (const f of ['kt-KTSeedProbe.ttf', 'kt-KTDriveTest.ttf']) fs.rmSync(path.join(MPVFONTS, f), { force: true });
  wipe();
  await step('fonts: launch', async () => { await launch(exe, 'fonts'); return { note: `pid ${app.proc.pid}, CDP ${app.port}` }; });
  if (!app) return;
  const g0 = await geom().catch(() => null);
  if (g0) { await win({ op: 'front', hwnd: g0.top.hwnd }).catch(() => {}); await win({ op: 'place', hwnd: g0.top.hwnd, x: 0, y: 0, w: g0.screen.w, h: g0.screen.h - 48 }); await sleep(1500); }
  await settings({});
  await toSubSettings(true);
  await step('fonts 0: the program\'s own font seeded into mpv\'s fonts folder at start (fontseed.rs)', async () => {
    const got = await until(() => mpvFontFiles().includes('kt-KTSeedProbe.ttf'), 15000);
    const s = await shot('fonts-settings');
    must(got, `no kt-KTSeedProbe.ttf in ${MPVFONTS}: ${mpvFontFiles().join(', ')}`);
    return { shot: s.file, note: `${MPVFONTS}: ${mpvFontFiles().join(', ')}` };
  });

  // ---- 1. a font file added (Settings → Player → Subtitles → «Add font files…»: fonts.ts addFontsReport, its toasts)
  await step('fonts 1a: KTDriveTest.ttf added through «Add font files…» → «Fonts added: 1», listed as «KT Drive Test»', async () => {
    const t = await addFile(F('KTDriveTest.ttf')); const rows = await appFonts(); const s = await shot('fonts-added'); await closeSheets();
    must(t.some((x) => /Fonts added: 1/.test(x)), 'toasts ' + JSON.stringify(t));
    must(rows.filter((r) => /KT Drive Test/.test(r)).length === 1, 'the app\'s fonts: ' + JSON.stringify(rows));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}; the app's fonts ${JSON.stringify(rows)}` };
  });
  // ---- 2. a file that is not a font refused; the same font again «already there»
  await step('fonts 2a: a file that is not a font (not-a-font.ttf) refused — «not a font» toast, nothing added', async () => {
    const t = await addFile(F('not-a-font.ttf')); const s = await shot('fonts-not-a-font'); const rows = await appFonts(); await closeSheets();
    must(t.some((x) => /not a font file/.test(x) && /not-a-font\.ttf/.test(x)), 'toasts ' + JSON.stringify(t));
    must(rows.length === 1, 'the app\'s fonts: ' + JSON.stringify(rows));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}; the app's fonts ${JSON.stringify(rows)}` };
  });
  await step('fonts 2b: the same font added twice — «Already in the app», still one', async () => {
    const t = await addFile(F('KTDriveTest.ttf')); const s = await shot('fonts-already'); const rows = await appFonts(); await closeSheets();
    must(t.some((x) => /Already in the app: KTDriveTest\.ttf/.test(x)), 'toasts ' + JSON.stringify(t));
    must(!t.some((x) => /Fonts added/.test(x)) && rows.filter((r) => /KT Drive Test/.test(r)).length === 1, 'added again: ' + JSON.stringify({ t, rows }));
    return { shot: s.file, note: `toasts ${JSON.stringify(t)}; the app's fonts ${JSON.stringify(rows)}` };
  });

  // ---- 1b. chosen for subtitles in the player (the subtitles panel → «Subtitle appearance» → the font menu)
  await step('fonts 1b: «KT Drive Test» chosen in the player → mpv sub-font, kt-KTDriveTest.ttf in mpvfonts, libass draws it', async () => {
    const how = await play(F('plain.mp4'), F('plain.srt'), /Hamburgefonstiv/); must(how !== 'not shown', 'the plain subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    await ev(() => document.querySelector('[data-ctl="subs-menu"]').click());
    await app.page.waitForSelector('.pcx-pop-close[aria-label="Subtitle appearance"]', { timeout: 8000 }); await ev(() => document.querySelector('.pcx-pop-close[aria-label="Subtitle appearance"]').click());
    await app.page.waitForSelector('.pcx-sb-font', { state: 'attached', timeout: 8000 }); await ev(() => document.querySelector('.pcx-sb-font').click());
    await app.page.waitForSelector('.pcx-sb-fontmenu .pcx-sb-item', { timeout: 8000 }); await sleep(500);
    const items = await ev(() => [...document.querySelectorAll('.pcx-sb-fontmenu .pcx-sb-item')].map((e) => e.textContent.trim()));
    const sm = await shot('fonts-menu');
    must(await clickText('.pcx-sb-fontmenu .pcx-sb-item', /^KT Drive Test$/), 'not in the font menu: ' + JSON.stringify(items));
    await sleep(2500); await app.page.keyboard.press('Escape').catch(() => {});
    const d = await drawnIn('KT Drive Test'); const log = mpvLogNow(); const set = log.split(/\r?\n/).filter((l) => /Set property: sub-font="KT Drive Test"/.test(l));
    const sf = await get('sub-font'); const pf = await prefFont(); const files = mpvFontFiles(); const s = await subShot('fonts-drive-test-subtitle'); keepLog('1b-chosen');
    proof('1b chosen: KT Drive Test', [...set, ...d.lines, `mpvfonts: ${files.join(', ')}`]);
    must(pf === 'KT Drive Test', 'prefs subFont ' + JSON.stringify(pf)); must(sf === 'KT Drive Test', 'mpv sub-font ' + JSON.stringify(sf));
    must(set.length, 'mpv\'s log has no «Set property: sub-font="KT Drive Test"»'); must(files.includes('kt-KTDriveTest.ttf'), 'no kt-KTDriveTest.ttf in mpvfonts: ' + files.join(', '));
    must(d.ok, 'libass did not take KT Drive Test: ' + JSON.stringify(d.lines.slice(-4)));
    return { shot: [sm.file, s.file].join(', '), note: `subtitle ${how}; ${set[set.length - 1].trim()}; ${d.lines.filter((l) => l.includes(d.ps)).slice(-1)[0].trim()}; mpvfonts has kt-KTDriveTest.ttf` };
  });
  await pixelStep('fonts 1b pixels: the line mpv drew matches libass\'s «KT Drive Test», not the default', '1b', { video: F('plain.mp4'), sub: F('plain.srt'), plain: true, fam: 'KT Drive Test', alt: DEFAULT_FAM });
  await closePlayer();

  // ---- 3. a fonts folder chosen (Settings → «Choose a folder»: fontDir.ts chooseFolder, the shell's folder dialog
  // answered with the test folder), a styled subtitle naming a family only that folder has
  await toSubSettings();
  await step('fonts 3a: the fonts folder chosen → «Fonts found: 1», «KT Folder Face»', async () => {
    const stub = await ev((d) => { window.kurokawaTools.pickDir = async () => d; return String(window.kurokawaTools.pickDir).includes('=>'); }, F('fontdir'));
    must(stub, 'the folder dialog could not be answered (kurokawaTools.pickDir not replaceable)');
    must(await clickText('[data-row="fontdir"] button', /^Choose a folder$/), 'no «Choose a folder» button');
    const ok = await until(() => ev(() => /Fonts found: 1/.test(document.querySelector('.kt-fontdir')?.textContent || '') && /KT Folder Face/.test(document.querySelector('.kt-fontdir')?.textContent || '')), 20000);
    const txt = await ev(() => document.querySelector('.kt-fontdir')?.textContent.replace(/\s+/g, ' ').trim()); const s = await shot('fonts-folder-chosen');
    must(ok, 'the folder row: ' + txt);
    return { shot: s.file, note: txt };
  });
  await step('fonts 3b: folder.ass (style font «KT Folder Face») drawn by libass in the folder\'s font', async () => {
    const before = new Set(mpvFontFiles());
    const how = await play(F('folder.mp4'), F('folder.ass'), /Hamburgefonstiv/); must(how !== 'not shown', 'the subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    const d = await drawnIn('KT Folder Face'); const added = mpvFontFiles().filter((f) => !before.has(f)); const s = await subShot('fonts-folder-subtitle'); keepLog('3b-folder');
    proof('3b fonts folder: KT Folder Face', [...d.lines, `new in mpvfonts: ${added.join(', ') || 'none'}`]);
    must(d.ok, 'libass did not take KT Folder Face: ' + JSON.stringify(d.lines.slice(-4)));
    return { shot: s.file, note: `subtitle ${how}; ${d.lines.filter((l) => l.includes(d.ps)).slice(-1)[0].trim()}; new in mpvfonts: ${added.join(', ') || 'none'}` };
  });
  await pixelStep('fonts 3b pixels: the line mpv drew matches libass\'s «KT Folder Face», not the default', '3b', { video: F('folder.mp4'), sub: F('folder.ass'), fam: 'KT Folder Face', alt: DEFAULT_FAM });
  await closePlayer();

  // ---- 4. a styled subtitle's own [Fonts] part, and a font attached to an .mkv (mpv's embeddedfonts)
  await step('fonts 4a: embedded.ass — «KT Embedded Face» from the subtitle\'s own [Fonts] part', async () => {
    const before = new Set(mpvFontFiles());
    const how = await play(F('embedded.mp4'), F('embedded.ass'), /Hamburgefonstiv/); must(how !== 'not shown', 'the subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    const d = await drawnIn('KT Embedded Face'); const added = mpvFontFiles().filter((f) => !before.has(f)); const s = await subShot('fonts-embedded-subtitle'); keepLog('4a-embedded');
    proof('4a [Fonts] part: KT Embedded Face', [...d.lines, `new in mpvfonts: ${added.join(', ') || 'none'}`]);
    must(d.ok, 'libass did not take KT Embedded Face: ' + JSON.stringify(d.lines.slice(-4)));
    must(!added.some((f) => /embedded/i.test(f)), 'the face came from a copy in mpvfonts: ' + added.join(', '));
    return { shot: s.file, note: `subtitle ${how}; ${d.lines.filter((l) => l.includes(d.ps)).slice(-1)[0].trim()}; nothing of it in mpvfonts (new: ${added.join(', ') || 'none'})` };
  });
  await pixelStep('fonts 4a pixels: the line mpv drew matches libass\'s «KT Embedded Face», not the default', '4a', { video: F('embedded.mp4'), sub: F('embedded.ass'), fam: 'KT Embedded Face', alt: DEFAULT_FAM });
  await closePlayer();
  await step('fonts 4b: attached.mkv — «KT Attached Face» from the font attached to the video', async () => {
    const before = new Set(mpvFontFiles());
    const how = await play(F('attached.mkv'), null, /Hamburgefonstiv/); must(how !== 'not shown', 'the subtitle is not shown: ' + JSON.stringify(await get('sub-text')));
    const d = await drawnIn('KT Attached Face'); const added = mpvFontFiles().filter((f) => !before.has(f)); const s = await subShot('fonts-attached-subtitle'); keepLog('4b-attached');
    // (The page may also put the attachment — read by ffmpeg — in mpvfonts, then rebuild the renderer: libass's FIRST
    // choice, logged before any «sub-fonts-dir» write after the file opened, can only be the attachment itself.)
    const L = mpvLogNow().split(/\r?\n/); const iAtt = L.findIndex((l) => /\[mkv\] Attachment: KTAttachedFace\.ttf/.test(l));
    const iSel = L.findIndex((l, i) => i > iAtt && l.includes('fontselect: (KT Attached Face,') && l.includes(d.ps)); const iDir = L.findIndex((l, i) => i > iAtt && /Set property: sub-fonts-dir=/.test(l));
    const att = L.filter((l) => /\[mkv\].*ttachment/.test(l)).slice(0, 4); const rebuilt = iDir >= 0 ? [L[iDir]] : [];
    proof('4b .mkv attachment: KT Attached Face', [...att, ...d.lines, ...rebuilt, `new in mpvfonts: ${added.join(', ') || 'none'}`]);
    must(d.ok, 'libass did not take KT Attached Face: ' + JSON.stringify(d.lines.slice(-4)));
    must(iAtt >= 0, 'mpv\'s log has no «[mkv] Attachment: KTAttachedFace.ttf»');
    must(iSel >= 0 && (iDir < 0 || iSel < iDir), `libass's first choice of the face came after the renderer was rebuilt (select line ${iSel}, rebuild line ${iDir}): it may be the copy`);
    return { shot: s.file, note: `subtitle ${how}; ${L[iAtt].trim()}; first ${L[iSel].trim()}${iDir >= 0 ? ` — before the rebuild ${L[iDir].trim().slice(0, 60)}` : ''}; the page's copy in mpvfonts: ${added.join(', ') || 'none'}` };
  });
  await pixelStep('fonts 4b pixels: the line mpv drew matches libass\'s «KT Attached Face», not the default', '4b', { video: F('attached.mkv'), sub: F('attached.mkv'), fam: 'KT Attached Face', alt: DEFAULT_FAM });
  await closePlayer();

  // ---- 5. the added font removed (The app's fonts → its bin; the Undo let run out): its kt- copy leaves mpvfonts
  // (fontseed.rs kt_mpv_font_remove), the choice goes back to the default, the program's own fonts stay
  await toSubSettings();
  await step('fonts 5a: «KT Drive Test» removed → kt-KTDriveTest.ttf and its font-set copies gone from mpvfonts, the program\'s own fonts kept, the choice back to the default', async () => {
    const rows = await appFonts();
    const bin = await ev(() => { const r = [...document.querySelectorAll('.sheet .dest-row')].find((x) => /KT Drive Test/.test(x.textContent)); const b = r && r.querySelector('button'); if (b) b.click(); return !!b; });
    must(bin, 'no remove button on its row: ' + JSON.stringify(rows));
    await sleep(800); const s0 = await shot('fonts-removed-undo');
    const gone = await until(() => !mpvFontFiles().includes('kt-KTDriveTest.ttf'), 20000); await until(() => !mpvFontFiles().some((f) => f.includes(setHash('KT Drive Test'))), 5000); await sleep(500);
    const files = mpvFontFiles(); const pf = await prefFont(); const left = await appFonts(); const s1 = await shot('fonts-removed'); await closeSheets();
    const keep = ['kt-KTSeedProbe.ttf', 'kt-uthman.ttf', 'kt-latin.ttf'].filter((f) => !files.includes(f));
    const sets = files.filter((f) => f.includes(setHash('KT Drive Test')));
    proof('5a removed: KT Drive Test', [`mpvfonts after: ${files.join(', ')}`, `prefs subFont: ${JSON.stringify(pf)}`, `KT Drive Test's font-set copies still there: ${sets.join(', ') || 'none'}`]);
    must(gone, 'kt-KTDriveTest.ttf still in mpvfonts 20 s after: ' + files.join(', '));
    must(!keep.length, 'the program\'s own fonts gone too: ' + keep.join(', '));
    must(!sets.length, '«KT Drive Test»\'s font-set copies (fontSet.ts, renamed to its family) left: ' + sets.join(', '));
    must(pf === '', 'the choice is still ' + JSON.stringify(pf)); must(!left.some((r) => /KT Drive Test/.test(r)), 'still listed: ' + JSON.stringify(left));
    return { shot: [s0.file, s1.file].join(', '), note: `mpvfonts now: ${files.join(', ')}; prefs subFont ''` };
  });
  await step('fonts 5b: played again — mpv\'s sub-font is the default, not «KT Drive Test»', async () => {
    const how = await play(F('plain.mp4'), F('plain.srt'), /Hamburgefonstiv/); must(how !== 'not shown', 'the plain subtitle is not shown');
    const sf = await get('sub-font'); const set = mpvLogNow().split(/\r?\n/).filter((l) => /Set property: sub-font=/.test(l));
    const fam = String(sf || ''); const d = fam ? await until(() => selectLines(mpvLogNow(), fam).length > 0, 10000).then(() => selectLines(mpvLogNow(), fam)) : [];
    const s = await subShot('fonts-default-again'); keepLog('5b-default');
    proof('5b default again', [...set, ...d, ...selectLines(mpvLogNow(), 'KT Drive Test')]);
    must(sf && sf !== 'KT Drive Test', 'mpv sub-font ' + JSON.stringify(sf)); must(!set.some((l) => /KT Drive Test/.test(l)), 'KT Drive Test still set: ' + set.join(' | '));
    return { shot: s.file, note: `subtitle ${how}; ${set.slice(-1)[0]?.trim() || '(no Set property line)'}; ${d.slice(-1)[0]?.trim() || '(no fontselect line for the default)'}` };
  });
  await pixelStep('fonts 5b pixels: the line mpv drew matches libass\'s default font, not the removed «KT Drive Test»', '5b', { video: F('plain.mp4'), sub: F('plain.srt'), plain: true, fam: DEFAULT_FAM, alt: 'KT Drive Test', altFonts: [F('KTDriveTest.ttf')] });
  await closePlayer();
  await quit();
}

// ================= pack: the mpv pack fetched from a loopback «release» =================
async function packPhase(exe, packDir) {
  const part = JSON.parse(fs.readFileSync(fs.readdirSync(packDir).filter((f) => f.endsWith('.packpart.json')).map((f) => path.join(packDir, f))[0], 'utf8'));
  const key = Object.keys(part)[0]; const entry = part[key]; const gz = path.join(packDir, entry.file);
  const manifest = { packs: { mpv: { [key]: { file: entry.file, size: entry.size, sha256: entry.sha256, version: entry.version } } }, versions: { mpv: entry.version } };
  // (A throttled server with Range; `cut`: the connection dropped and the server closed after that many bytes.)
  let server = null; let cut = 0; let backAfter = 0; let lastPort = 0; const seen = []; const socks = new Set();
  const start = (port) => new Promise((res) => {
    server = http.createServer((q, s) => {
      seen.push(`${q.method} ${q.url} range=${q.headers.range || '-'}`); log(`   [server] ${q.method} ${q.url} range=${q.headers.range || '-'}`);
      if (q.url.endsWith('/KurokawaTools-packs.json')) { s.writeHead(200, { 'content-type': 'application/json' }); s.end(JSON.stringify(manifest)); return; }
      if (!q.url.endsWith('/' + entry.file)) { s.writeHead(404); s.end(); return; }
      const all = fs.readFileSync(gz); let from = 0; const m = /bytes=(\d+)-/.exec(q.headers.range || '');
      if (m) { from = Number(m[1]); s.writeHead(206, { 'content-length': all.length - from, 'content-range': `bytes ${from}-${all.length - 1}/${all.length}`, 'accept-ranges': 'bytes', 'content-type': 'application/gzip' }); }
      else s.writeHead(200, { 'content-length': all.length, 'accept-ranges': 'bytes', 'content-type': 'application/gzip' });
      let at = from; let sent = 0;
      const pump = () => {
        if (s.destroyed) return;
        if (cut && sent >= cut) { log(`   [server] cut after ${sent} bytes (at ${at})${backAfter ? `; back in ${backAfter} ms` : ''}`); cut = 0; s.destroy(); stop(); if (backAfter) setTimeout(() => { start(lastPort).then(() => log('   [server] back')); }, backAfter); return; }
        if (at >= all.length) { s.end(); return; }
        const n = Math.min(128 * 1024, all.length - at); s.write(all.subarray(at, at + n)); at += n; sent += n; setTimeout(pump, 40);
      };
      pump();
    });
    server.on('connection', (c) => { socks.add(c); c.on('close', () => socks.delete(c)); });
    server.listen(port, '127.0.0.1', () => { lastPort = server.address().port; res(lastPort); });
  });
  const stop = () => { if (!server) return; const s = server; server = null; s.close(); for (const c of socks) c.destroy(); };
  const port = await start(0);
  const baseUrl = `http://127.0.0.1:${port}/`;
  log(`   pack server ${baseUrl}: ${entry.file} ${entry.size} bytes, sha256 ${entry.sha256}`);
  wipe();
  await step('pack: launch without libmpv-2.dll (loopback release)', async () => { await launch(exe, 'pack', `window.__KT_TEST_PACKS_BASE__ = ${JSON.stringify(baseUrl)};`); const av = await ev(() => window.kurokawaTools.mpvAvailable()); const st = await ev(() => window.kurokawaTools.packStatus()); must(!av.available, 'mpv already available: ' + JSON.stringify(av)); return { note: `mpvAvailable ${JSON.stringify(av)}; packStatus ${JSON.stringify(st)}` }; });
  if (!app) { stop(); return; }
  // (One reload for the settings; after that only the address changes — a reload would lose the page's side of a download.)
  await settings({});
  await ev(() => { location.hash = '#/settings/player/decoding'; location.reload(); }); await sleep(2000);
  await app.page.waitForFunction(() => !!window.kurokawaTools && !!document.querySelector('.nav-rail'), null, { timeout: 30000 });
  await ev(() => { window.__packProg = []; window.kurokawaTools.onPackProgress((p) => window.__packProg.push(p)); });
  const toDecoding = async () => { await ev(() => { location.hash = '#/settings/player/decoding'; }); await sleep(1200); await app.page.waitForSelector('.kt-pc-engine-pack', { timeout: 30000 }); };
  const cardText = () => ev(() => { const c = document.querySelector('.get-card'); return c ? c.textContent.replace(/\s+/g, ' ').trim() : null; });
  await step('pack: engine row says «not downloaded» with its size', async () => {
    await toDecoding(); await app.page.waitForSelector('.kt-pc-engine-pack[data-state=none]', { timeout: 30000 }); await sleep(1500);
    const txt = await ev(() => document.querySelector('.kt-pc-engine-pack').textContent);
    const s = await shot('pack-none');
    must(/MB/.test(txt), 'no size: ' + txt);
    return { shot: s.file, note: txt };
  });
  // (A play without libmpv-2.dll: the card fetches mpv's files at once; the server stops at 40 % and stays down — the card
  // must say so (the shell tries 6 times, ~45 s), and «Not now» must leave nothing playing — never the web view's player.)
  cut = Math.floor(entry.size * 0.4); backAfter = 0;
  await step('pack: play without mpv → fetched at once → server stops mid-way → message, nothing plays', async () => {
    await toFiles(false); await openVideo();
    await app.page.waitForSelector('.get-card', { timeout: 20000 });
    const s0 = await shot('pack-first-play-card');
    await app.page.waitForFunction(() => (window.__packProg || []).length > 0, null, { timeout: 30000 });
    const t0 = Date.now();
    await app.page.waitForFunction(() => { const e = document.querySelector('.get-card .get-status'); return e && !e.hidden && e.textContent.trim(); }, null, { timeout: 150000 }).catch(() => null);
    const waited = Math.round((Date.now() - t0) / 1000);
    const msg = await ev(() => { const e = document.querySelector('.get-card .get-status'); return e && !e.hidden ? e.textContent.trim() : ''; });
    const s1 = await shot('pack-cut-message'); const ct = await cardText();
    await ev(() => { const b = document.querySelector('.get-card .btn.text'); if (b) b.click(); });
    await sleep(2500);
    const after = await ev(() => ({ player: !!document.querySelector('.kt-player'), video: !!document.querySelector('.kt-player video:not(.kt-mpv-video)') }));
    const ts = await toasts(); const s2 = await shot('pack-cut-nothing-plays');
    await closePlayer();
    must(server === null, 'the server was not cut');
    must(msg, `no message on the card ${waited} s after the cut (card: ${ct})`);
    must(!after.player && !after.video, 'something played without mpv: ' + JSON.stringify(after));
    must(/mpv's files are missing/.test(ts), 'not said that mpv\'s files are missing: ' + JSON.stringify(ts));
    return { shot: [s0.file, s1.file, s2.file].join(', '), note: `message after ${waited} s: ${JSON.stringify(msg)}; toasts ${JSON.stringify(ts)}` };
  });
  // (Settings → Download; the server stops at 40 % and is back 4 s later: the shell's next try asks for the rest (Range),
  // the SHA-256 is checked, the row says «ready».)
  if (!server) await start(port); cut = Math.floor(entry.size * 0.4); backAfter = 4000;
  await step('pack: Download → server drops at 40 % and comes back → resumed → ready (SHA-256 checked)', async () => {
    await toDecoding(); await app.page.waitForSelector('.kt-pc-engine-pack[data-state=none] [data-act=get-mpv]', { timeout: 30000 });
    const n0 = seen.length;
    await app.page.click('[data-act=get-mpv]');
    let mid = '';
    if (await app.page.waitForSelector('.kt-pc-engine-pack[data-state=getting]', { timeout: 30000 }).then(() => true, () => false)) { await sleep(2500); mid = (await shot('pack-getting')).file; }
    await app.page.waitForSelector('.kt-pc-engine-pack[data-state=ready]', { timeout: 240000 }).catch(() => null);
    await sleep(800);
    const state = await ev(() => { const e = document.querySelector('.kt-pc-engine-pack'); return e ? e.dataset.state + ' · ' + e.textContent : null; });
    const ct = await cardText(); const s = await shot('pack-ready');
    const reqs = seen.slice(n0).filter((l) => l.includes(entry.file));
    const st = await ev(() => window.kurokawaTools.packStatus());
    must(/^ready/.test(state || ''), `row ${state}; card ${ct}; requests ${JSON.stringify(reqs)}`);
    must(st.mpv && st.mpv.version === entry.version, 'packStatus ' + JSON.stringify(st.mpv));
    must(reqs.some((l) => /range=bytes=[1-9]/.test(l)), 'not resumed: ' + JSON.stringify(reqs));
    must(/range=bytes=[1-9]/.test(reqs[0] || ''), 'the new Download started from 0, not from the last one\'s part: ' + JSON.stringify(reqs));
    return { shot: [mid, s.file].filter(Boolean).join(', '), note: `requests ${JSON.stringify(reqs)}; packStatus.mpv ${JSON.stringify(st.mpv)}` };
  });
  await step('pack: play with mpv from the pack', async () => {
    await toFiles(false); await openVideo(); await mpvEvent('restart', 30000);
    const t1 = Number(await get('time-pos')); await sleep(2000); const t2 = Number(await get('time-pos'));
    const g = await geom(); const vr = toScreen(g, await cssRect('.kt-mpv-video')); await wakeAt(vr.x + vr.w / 2, vr.y + vr.h / 2); await sleep(300);
    const s = await shot('pack-mpv-playing', { centre: inner(vr, 0.4) });
    await closePlayer();
    must(t2 > t1, `time ${t1} → ${t2}`); must(picture(s.regions.centre), 'flat picture');
    return { shot: s.file, note: `time-pos ${t1.toFixed(2)} → ${t2.toFixed(2)}` };
  });
  await quit(); stop();
}

// ================= run =================
const timer = setTimeout(() => { log('DRIVE TIMEOUT'); finish(); }, Number(process.env.KT_DRIVE_TIMEOUT_MS || 20 * 60000));
let done = false;
async function finish() {
  if (done) return; done = true; clearTimeout(timer);
  try { await quit(); } catch { /* gone */ }
  try { ps.stdin.end(); ps.kill(); } catch { /* gone */ }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify(results, null, 1));
  const md = ['| Step | Result | Note | Picture |', '|---|---|---|---|', ...results.map((r) => `| ${r.step} | ${r.ok ? 'pass' : r.ok === null ? 'info' : r.required ? '**FAIL**' : 'fail (not required)'} | ${r.note.replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 300)} | ${r.shot} |`)].join('\n');
  fs.writeFileSync(path.join(OUT, 'summary.md'), md + '\n');
  console.log(md);
  const bad = results.filter((r) => r.ok === false && r.required);
  process.exit(bad.length ? 1 : 0);
}
try {
  if (PHASE === 'main' || PHASE === 'all') await main(path.resolve(args.exe));
  if ((PHASE === 'fonts' || PHASE === 'all') && args.fonts) await fontsPhase(path.resolve(args.exe), path.resolve(args.fonts));
  if ((PHASE === 'pack' || PHASE === 'all') && args.pack && args['pack-exe']) await packPhase(path.resolve(args['pack-exe']), path.resolve(args.pack));
} catch (e) { record('driver', false, e.stack || String(e)); }
await finish();
