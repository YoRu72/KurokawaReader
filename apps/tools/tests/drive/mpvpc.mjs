// PC mpv driven end to end in the Linux test build (internal; never in CI — Linux is not shipped): a steps file for
// scripts/linux-testbuild.sh — KT_DRIVE_STEPS=apps/tools/tests/drive/mpvpc.mjs scripts/linux-testbuild.sh <out> <video>.
// mpv chosen in Settings → Player → Video & decoder (its row, its sheet); libmpv made to look missing (the bridge's
// answer replaced): the web view's own player plays it instead, with a toast; then the video opened from the Files page
// in the app's own player: the shell's mpv (src-tauri/src/mpvwin.rs; on Linux libmpv.so.2 into the window's X11 id,
// vo=x11, its window kept on the page's video rectangle) must play it — the place moving, a length, a track list —;
// pause, seek, speed and volume through the page's own keys; the window resized and mpv's X window following the
// video's new rectangle; a mixed Arabic + English subtitle line (the subtitle font set, fontSet.ts) and an ASS file
// (KT_DRIVE_ASS) added through the page's mpv control; WebDriver's picture of the page and, with ImageMagick, the
// whole X screen (mpv's own window is not in WebDriver's picture) saved beside the run's others. Throws (the run fails)
// when mpv is not there or does not do what it was asked.
import { execFileSync } from 'node:child_process';

export default async (a) => {
  const out = process.env.KT_DRIVE_OUT || '/tmp';
  const ass = process.env.KT_DRIVE_ASS || '';
  // (KT_DRIVE_LANG=ar: the same run in Arabic — its pictures named with the language.)
  const lang = process.env.KT_DRIVE_LANG || 'en';
  const screen = (name) => { try { execFileSync('import', ['-window', 'root', `${out}/${name}-screen.png`]); console.log(`   screen ${out}/${name}-screen.png`); } catch (e) { console.log('   no X screenshot: ' + e.message); } };
  const must = (c, what) => { if (!c) throw new Error(what); };
  await a.wait('return !!window.kurokawaTools && !!document.querySelector(".nav-rail")', 30000);
  const av = await a.jsAsync('var done = arguments[arguments.length - 1]; window.kurokawaTools.mpvAvailable().then(done, function (e) { done({ error: String(e) }); });');
  console.log('   mpvAvailable: ' + JSON.stringify(av));
  must(av && av.available, 'mpv not available: ' + JSON.stringify(av));
  must(a.media, 'no video given');
  const dir = a.media.replace(/\/[^/]*$/, ''); const name = a.media.split('/').pop();
  // (Settings → Player → Video & decoder: «Playback engine», In-app (HTML5) by default, mpv picked from its sheet.)
  await a.js('localStorage.setItem("kr.lang", arguments[0]); var s = JSON.parse(localStorage.getItem("kt.settings") || "{}"); s.playerWith = "app"; s.addons = Array.from(new Set((s.addons || []).concat("player"))); delete s.pcEngine; localStorage.setItem("kt.settings", JSON.stringify(s)); location.hash = "#/settings/player/decoding"; location.reload();', lang);
  await a.wait('return !!document.querySelector("#player .kt-pc-engine .pick-btn")', 20000); await a.sleep(500);
  const row0 = await a.js('return document.querySelector("#player .kt-pc-engine").textContent;'); console.log('   engine row: ' + row0);
  must(/HTML5/.test(row0), 'the engine row does not start at In-app (HTML5)');
  await a.shot('mpvpc-settings-engine');
  await a.js('document.querySelector("#player .kt-pc-engine .pick-btn").click();'); await a.sleep(500);
  await a.js('var o = Array.prototype.slice.call(document.querySelectorAll(".sheet .dest-row, .sheet [role=option], .sheet button")).filter(function (e) { return e.textContent.trim() === "mpv"; })[0]; o.click();'); await a.sleep(800);
  const kept = await a.js('return JSON.parse(localStorage.getItem("kt.settings")).pcEngine;'); console.log('   engine chosen in Settings: ' + kept);
  must(kept === 'mpv', 'mpv not kept from Settings');
  await a.shot('mpvpc-settings-mpv');
  const sel = '.files-name[title="' + name.replace(/"/g, '\\"') + '"]';
  const toFiles = async () => { await a.js('location.hash = "#/files?p=" + encodeURIComponent(arguments[0]); location.reload();', dir); await a.sleep(2000); await a.wait('return !!document.querySelector(' + JSON.stringify(sel) + ')', 20000); };
  // (libmpv missing — the bridge's answer replaced for this page: the web view's own player, a toast saying so.)
  await toFiles();
  await a.js('window.kurokawaTools.mpvAvailable = function () { return Promise.resolve({ available: false, reason: "libmpv.so.2 not found (test)" }); };');
  await a.click(sel);
  await a.wait('return !!document.querySelector(".kt-player video")', 20000); await a.sleep(800);
  const miss = await a.js('return { mpv: !!document.querySelector(".kt-mpv-video"), on: document.documentElement.classList.contains("kt-mpv-on"), toast: Array.prototype.map.call(document.querySelectorAll(".toast"), function (e) { return e.textContent; }).join(" | ") };');
  console.log('   libmpv missing: ' + JSON.stringify(miss));
  must(!miss.mpv && !miss.on && (lang !== 'en' || /mpv isn't available/.test(miss.toast)) && !!miss.toast, 'libmpv missing: no fallback to the web view with its message');
  await a.shot('mpvpc-missing');
  await toFiles();
  // (Every kt:mpv event kept for the checks below.)
  await a.js('window.__mpvEv = []; window.kurokawaTools.onMpv(function (e) { window.__mpvEv.push(e); });');
  await a.click(sel);
  await a.wait('return document.documentElement.classList.contains("kt-mpv-on") && !!document.querySelector(".kt-mpv-video")', 20000);
  const get = (n) => a.jsAsync('var done = arguments[arguments.length - 1]; window.kurokawaTools.mpvGet({ name: arguments[0] }).then(function (r) { done(r.value); }, function (e) { done("ERR " + e); });', n);
  await a.wait('return (window.__mpvEv || []).some(function (e) { return e.event === "loaded"; })', 20000);
  const t1 = Number(await get('time-pos')); await a.sleep(1500); const t2 = Number(await get('time-pos'));
  const dur = Number(await get('duration')); const tracks = JSON.parse((await get('track-list')) || '[]');
  console.log(`   playing in mpv: time-pos ${t1} → ${t2}, duration ${dur}, tracks ${tracks.map((t) => t.type + ':' + (t.codec || '')).join(', ')}`);
  must(t2 > t1 && dur > 0 && tracks.some((t) => t.type === 'video'), 'mpv is not playing');
  const facade = await a.js('var v = document.querySelector(".kt-mpv-video"); return { paused: v.paused, t: v.currentTime, d: v.duration };');
  console.log('   the page\'s stand-in: ' + JSON.stringify(facade));
  must(facade.d > 0 && facade.t > 0, 'the page did not hear mpv');
  await a.sleep(500); await a.shot('mpvpc-playing'); screen('mpvpc-playing');
  // (The page's own keys — the player's key table: Space, →, ], ↑.)
  // (A tap: down then up — Space plays or pauses on its key-up, a hold being 2×.)
  const key = (code, k) => a.js('var t = document.activeElement || document.body, c = arguments[0], k = arguments[1]; ["keydown", "keyup"].forEach(function (y) { t.dispatchEvent(new KeyboardEvent(y, { code: c, key: k, bubbles: true, cancelable: true })); });', code, k);
  // (M6/M7: the stats panel with mpv's own numbers, the chapter marks on the seek bar, frames saved through the shell
  // with and without the subtitles mpv draws, and the frame as a data URL — pictures kept for the reader.)
  const ctrlKey = (code, k) => a.js('var t = document.activeElement || document.body, c = arguments[0], k = arguments[1]; ["keydown", "keyup"].forEach(function (y) { t.dispatchEvent(new KeyboardEvent(y, { code: c, key: k, ctrlKey: true, bubbles: true, cancelable: true })); });', code, k);
  const statsShot = async (name) => {
    await ctrlKey('KeyI', 'i'); await a.sleep(2500);
    await a.js('var s = document.querySelector(".kt-stage") || document.querySelector(".kt-player"); var r = s.getBoundingClientRect(); s.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, pointerType: "mouse" }));'); await a.sleep(400);
    const st = await a.js('return { rows: Array.prototype.map.call(document.querySelectorAll(".kt-stats-row"), function (r) { return r.textContent; }), ticks: document.querySelectorAll(".kt-player .kt-chapter").length };');
    console.log(`   ${name}: stats ${JSON.stringify(st.rows)}, chapter marks ${st.ticks}`);
    must(st.rows.some((r) => /mpv/.test(r)) && st.rows.some((r) => /fps/.test(r)), 'the stats panel has no mpv numbers');
    await a.shot(name); screen(name);
    await ctrlKey('KeyI', 'i'); await a.sleep(300);
    return st;
  };
  await statsShot('m6-stats-' + lang);
  console.log(`   sound: aid ${await get('aid')}, output ${await get('current-ao')}, codec ${await get('audio-codec-name')}`);
  const sv = await a.jsAsync('var done = arguments[arguments.length - 1], L = arguments[0]; var k = window.kurokawaTools; k.mpvShot({ name: "m7-frame-with-subtitles-" + L + ".png", subs: true }).then(function (w) { return k.mpvShot({ name: "m7-frame-video-only-" + L + ".png", subs: false }).then(function (v) { return k.mpvFrame({ subs: false, format: "png" }).then(function (f) { done({ w: w, v: v, frame: f.url.slice(0, 30), len: f.url.length }); }); }); }, function (e) { done({ error: String(e) }); });', lang);
  console.log('   frames saved by the shell: ' + JSON.stringify(sv));
  must(sv && sv.w && sv.v && /^data:image\/png;base64,/.test(sv.frame) && sv.len > 1000, 'the shell did not save the frames');
  try { execFileSync('cp', [sv.w.path, sv.v.path, out + '/']); } catch (e) { console.log('   copy failed: ' + e.message); }
  await key('Space', ' '); await a.sleep(800);
  const paused = await get('pause'); console.log('   Space → pause=' + paused); must(paused === 'yes', 'Space did not pause mpv');
  const before = Number(await get('time-pos')); await key('ArrowRight', 'ArrowRight'); await a.sleep(1200);
  const after = Number(await get('time-pos')); console.log(`   → seek: ${before} → ${after}`); must(after > before + 1, 'ArrowRight did not seek mpv');
  await key('BracketRight', ']'); await a.sleep(500);
  const speed = Number(await get('speed')); console.log('   ] → speed ' + speed); must(speed > 1, '] did not speed mpv up');
  const vol0 = Number(await get('volume')); await key('ArrowDown', 'ArrowDown'); await a.sleep(500);
  const vol1 = Number(await get('volume')); console.log(`   ↓ → volume ${vol0} → ${vol1}`); must(vol1 < vol0, 'ArrowDown did not lower mpv\'s volume');
  await key('Space', ' '); await a.sleep(800); console.log('   Space → pause=' + (await get('pause')));
  // (The window resized: mpv's X window follows the video's new rectangle on the page.)
  await a.rect({ width: 1000, height: 620 }); await a.sleep(2000);
  const r = await a.js('var r = document.querySelector(".kt-mpv-video").getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth, vh: innerHeight };');
  let tree = ''; try { tree = execFileSync('xwininfo', ['-root', '-tree'], { encoding: 'utf8' }); } catch (e) { tree = ''; }
  const sizes = [...tree.matchAll(/(\d+)x(\d+)\+(-?\d+)\+(-?\d+)/g)].map((m) => m.slice(1).map(Number));
  const hit = sizes.find(([w, h]) => Math.abs(w - r.w) <= 2 && Math.abs(h - r.h) <= 2 && !(w === r.vw && h === r.vh && (r.w !== r.vw || r.h !== r.vh)));
  console.log(`   resized to 1000×620: the video at ${JSON.stringify(r)}; an X window of its size: ${JSON.stringify(hit || null)}`);
  if (!hit) console.log(tree.split('\n').filter((l) => /\d+x\d+\+/.test(l) && !/has no name\): \(\)  1x1/.test(l)).slice(0, 40).join('\n'));
  must(!!hit, 'mpv\'s window did not follow the resize');
  await a.shot('mpvpc-resized'); screen('mpvpc-resized');
  // (A mixed Arabic + English line drawn by mpv's libass with the system's fonts off: the font set fills the Latin.)
  await a.js('var v = document.querySelector(".kt-mpv-video"); v._mpv.addSub(arguments[0], "mixed", true);', '1\n00:00:00,000 --> 10:00:00,000\nقال لي Hello world ثم مضى\n');
  await a.sleep(1500);
  console.log('   mixed line: sub-font ' + JSON.stringify(await get('sub-font')) + ', provider ' + (await get('sub-font-provider')) + ', fonts dir ' + (await get('sub-fonts-dir')) + ', sub-text ' + JSON.stringify(await get('sub-text')));
  must(/Hello world/.test((await get('sub-text')) || ''), 'the mixed line is not on in mpv');
  screen('mpvpc-mixed');
  if (ass) {
    await a.js('document.querySelector(".kt-mpv-video")._mpv.addSub(arguments[0], "test.ass");', ass);
    await a.sleep(1500);
    const subs = JSON.parse((await get('track-list')) || '[]').filter((t) => t.type === 'sub');
    console.log('   ASS added: ' + JSON.stringify(subs.map((t) => ({ id: t.id, codec: t.codec, selected: t.selected, external: t.external }))) + ', sid ' + (await get('sid')) + ', sub-text ' + JSON.stringify(await get('sub-text')));
    must(subs.some((t) => t.codec === 'ass' && t.selected), 'the ASS file is not selected in mpv');
    await a.sleep(1000); await a.shot('mpvpc-ass'); screen('mpvpc-ass');
  }
  const errs = await a.js('return (window.__mpvEv || []).filter(function (e) { return e.error; }).map(function (e) { return e.error; });');
  console.log('   errors heard: ' + JSON.stringify(errs));
  const counts = await a.js('var c = {}; (window.__mpvEv || []).forEach(function (e) { var k = e.prop || e.event || (e.log ? "log" : "?"); c[k] = (c[k] || 0) + 1; }); return c;');
  console.log('   events heard: ' + JSON.stringify(counts));
  // (Closed by the player's own back button: mpv let go, the page opaque again.)
  await a.js('document.querySelector(".pcx-back").click();'); await a.sleep(2000);
  const onAfter = await a.js('return document.documentElement.classList.contains("kt-mpv-on");'); const tAfter = await get('time-pos');
  console.log('   closed: html.kt-mpv-on ' + onAfter + ', time-pos ' + tAfter);
  must(!onAfter && tAfter === null, 'closing the player did not let mpv go');
  screen('mpvpc-closed');
  // (One episode after another: opened again in the same app three times — each to its first frame, then closed.)
  for (let i = 1; i <= 3; i++) {
    await toFiles();
    await a.js('window.__mpvEv = []; window.kurokawaTools.onMpv(function (e) { window.__mpvEv.push(e); });');
    await a.click(sel);
    await a.wait('return document.documentElement.classList.contains("kt-mpv-on") && (window.__mpvEv || []).some(function (e) { return e.event === "restart"; })', 20000).catch(() => { throw new Error('reopen ' + i + ': no first frame'); });
    const t = Number(await get('time-pos')); console.log(`   reopen ${i}: first frame, time-pos ${t}`);
    await a.js('document.querySelector(".pcx-back").click();'); await a.sleep(1500);
    must((await get('time-pos')) === null, 'reopen ' + i + ': closing did not let mpv go');
  }
};
