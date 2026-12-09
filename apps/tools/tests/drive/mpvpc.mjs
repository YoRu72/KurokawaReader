// PC mpv driven end to end in the Linux test build (internal; never in CI — Linux is not shipped): a steps file for
// scripts/linux-testbuild.sh — KT_DRIVE_STEPS=apps/tools/tests/drive/mpvpc.mjs scripts/linux-testbuild.sh <out> <video>.
// The hidden pref on (kt.pcEngine = mpv), the video opened from the Files page in the app's own player: the shell's mpv
// (src-tauri/src/mpvwin.rs; on Linux libmpv.so.2 into the window's X11 id, vo=x11) must play it — the place moving,
// a length, a track list —; pause, seek, speed and volume through the page's own keys; an ASS file (KT_DRIVE_ASS)
// added through the page's mpv control; WebDriver's picture of the page and, with ImageMagick, the whole X screen
// (mpv's own window is not in WebDriver's picture) saved beside the run's others. Throws (the run fails) when mpv is
// not there or does not do what it was asked.
import { execFileSync } from 'node:child_process';

export default async (a) => {
  const out = process.env.KT_DRIVE_OUT || '/tmp';
  const ass = process.env.KT_DRIVE_ASS || '';
  const screen = (name) => { try { execFileSync('import', ['-window', 'root', `${out}/${name}-screen.png`]); console.log(`   screen ${out}/${name}-screen.png`); } catch (e) { console.log('   no X screenshot: ' + e.message); } };
  const must = (c, what) => { if (!c) throw new Error(what); };
  await a.wait('return !!window.kurokawaTools && !!document.querySelector(".nav-rail")', 30000);
  const av = await a.jsAsync('var done = arguments[arguments.length - 1]; window.kurokawaTools.mpvAvailable().then(done, function (e) { done({ error: String(e) }); });');
  console.log('   mpvAvailable: ' + JSON.stringify(av));
  must(av && av.available, 'mpv not available: ' + JSON.stringify(av));
  must(a.media, 'no video given');
  const dir = a.media.replace(/\/[^/]*$/, ''); const name = a.media.split('/').pop();
  await a.js('var s = JSON.parse(localStorage.getItem("kt.settings") || "{}"); s.playerWith = "app"; s.addons = Array.from(new Set((s.addons || []).concat("player"))); localStorage.setItem("kt.settings", JSON.stringify(s)); localStorage.setItem("kt.pcEngine", "mpv"); location.hash = "#/files?p=" + encodeURIComponent(arguments[0]); location.reload();', dir);
  const sel = '.files-name[title="' + name.replace(/"/g, '\\"') + '"]';
  await a.wait('return !!document.querySelector(' + JSON.stringify(sel) + ')', 20000);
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
  await key('Space', ' '); await a.sleep(800);
  const paused = await get('pause'); console.log('   Space → pause=' + paused); must(paused === 'yes', 'Space did not pause mpv');
  const before = Number(await get('time-pos')); await key('ArrowRight', 'ArrowRight'); await a.sleep(1200);
  const after = Number(await get('time-pos')); console.log(`   → seek: ${before} → ${after}`); must(after > before + 1, 'ArrowRight did not seek mpv');
  await key('BracketRight', ']'); await a.sleep(500);
  const speed = Number(await get('speed')); console.log('   ] → speed ' + speed); must(speed > 1, '] did not speed mpv up');
  const vol0 = Number(await get('volume')); await key('ArrowDown', 'ArrowDown'); await a.sleep(500);
  const vol1 = Number(await get('volume')); console.log(`   ↓ → volume ${vol0} → ${vol1}`); must(vol1 < vol0, 'ArrowDown did not lower mpv\'s volume');
  await key('Space', ' '); await a.sleep(800); console.log('   Space → pause=' + (await get('pause')));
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
};
