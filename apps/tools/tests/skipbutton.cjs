// node tests/skipbutton.cjs [--shots <dir>]
// The skip button (src/player/skipState.ts, skipHost.ts). With a clock of the test's own: it shows on entering a part,
// counts 10 s only while the controls are hidden and playback runs, then turns quiet (tucked) but stays while the part
// lasts (Harbor's); its X tucks it into the controls (gone with them hidden, shown flat with them); a new part starts
// afresh; auto-skip once per part, not while paused or scrubbing, never a part sought into on purpose, Undo back to
// where playback was and the part left alone. In a browser (a
// computer at 1280 and a phone at 412, English and Arabic; a clip made here by ffmpeg with chapters, the chapters
// handed over as the shells' ffprobe would): the button labelled by kind, clear of the controls and the subtitles,
// ≥ 48 px on a phone / ≥ 40 on a computer; Enter (computer), a tap (phone) and a gamepad's A press it; it stays after
// 10 s, its X puts it away; «Undo skip» after a pressed skip and after auto-skip (Shift+K on a computer), back to where
// playback was, not skipped by itself again; no auto-skip after a deliberate seek.
// Screenshots only with --shots <dir>.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src'); const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
// (Headless Chromium may not paint the test video: the player's «picture can't be shown» sheet is put away first.)
const shot = async (p, name) => { await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove())); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name) }); };
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  // ---- the rules, with the test's own clock
  const out = await esb.build({ entryPoints: [path.join(SRC, 'player/skipState.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
  const M = (() => { const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; })();
  const segs = [{ kind: 'intro', start: 10, end: 100, source: 'chapters', confidence: 0.9 }, { kind: 'outro', start: 1300, end: 1390, source: 'chapters', confidence: 0.9 }];
  const mk = () => { let n = 1000; const S = new M.SkipState(() => n); S.setSegments(segs, 1420); return { S, go: (ms) => { n += ms; } }; };
  // (Settings' shape — the buttons, auto per kind — as the modes the rules read.)
  const modes = (o = {}) => { const m = { ...M.SKIP_DEFAULTS.mode, ...(o.mode || {}) }; for (const k of ['intro', 'recap', 'outro', 'preview']) m[k] = o.auto?.[k] ? 'auto' : o.buttons === false ? 'off' : m[k]; return { mode: m }; };
  const P = (o = {}) => ({ controls: false, playing: true, scrubbing: false, prefs: modes(o) });
  ok('numbers: «Undo skip» 4 s (Harbor\'s)', M.UNDO_MS === 4000);
  ok('numbers: shown 10 s; a button for every kind, no auto-skip, silences left alone by default', M.SKIP_SHOW_MS === 10000 && ['intro', 'recap', 'outro', 'preview', 'sponsor'].every((k) => M.SKIP_DEFAULTS.mode[k] === 'button') && M.SKIP_DEFAULTS.mode.silence === 'off');
  { const { S, go } = mk(); const v0 = S.tick(5, P()); const v1 = S.tick(10, P());
    ok('before the part: nothing; entering it: the button floats', v0.mode === 'none' && v1.mode === 'float' && v1.seg.kind === 'intro');
    let v; for (let i = 0; i < 9; i++) { go(1000); v = S.tick(11 + i, P()); } ok('9 s on: still floating, 90 % used', v.mode === 'float' && Math.abs(v.progress - 0.9) < 0.01, v);
    go(1000); v = S.tick(21, P()); ok('10 s on: tucked (quiet) — still there with the controls hidden, while the part lasts', v.mode === 'tucked' && v.seg?.kind === 'intro', v);
    S.dismiss(); go(500); v = S.tick(21.2, P()); ok('its X: gone while the controls are hidden', v.mode === 'none' && v.seg === null, v);
    go(500); v = S.tick(21.5, { ...P(), controls: true }); ok('…shown, tucked, with the controls (still reachable inside the part)', v.mode === 'tucked' && v.seg.kind === 'intro', v);
    go(500); v = S.tick(100, { ...P(), controls: true }); ok('the part over: no button even with the controls', v.mode === 'none');
    go(500); v = S.tick(1300, P()); ok('a new part: afresh (floating, its count from zero)', v.mode === 'float' && v.progress < 0.1 && v.seg.kind === 'outro'); }
  { const { S, go } = mk(); S.tick(10, P()); for (let i = 0; i < 20; i++) { go(1000); S.tick(11 + i, { ...P(), controls: true }); } const v = S.tick(31, P());
    ok('the 10 s count waits while the controls show', v.mode === 'float' && v.progress < 0.05, v); }
  { const { S, go } = mk(); S.tick(10, P()); for (let i = 0; i < 20; i++) { go(1000); S.tick(11, { ...P(), playing: false }); } ok('…and while paused', S.tick(11, P()).mode === 'float'); }
  { const { S } = mk(); const p = P({ auto: { intro: true, recap: false, outro: false, preview: false } });
    const v = S.tick(10.2, p); ok('auto-skip: the intro skipped to its end', v.auto && v.auto.kind === 'intro' && v.auto.to === 100, v);
    ok('…once per part (back inside it: the button, no second skip)', !S.tick(20, p).auto && S.tick(20, p).mode === 'float');
    const back = S.undo(v.auto.seg); ok('Undo → the part\'s start, and the part left alone', back === 10 && !S.tick(10.5, p).auto);
    ok('Undo with where playback was → there', S.undo(v.auto.seg, 12.5) === 12.5); }
  { const { S } = mk(); const p = P({ auto: { intro: true, recap: false, outro: false, preview: false } }); S.userSeek(30); S.tick(30, p);
    const to = S.press(segs[0]).to; const back = S.undo(segs[0], 30); ok('pressed, then Undo → where it was pressed (30 s), never auto-skipped after', to === 100 && back === 30 && !S.tick(30.5, p).auto && !S.tick(31, p).auto); }
  { const { S } = mk(); const p = P({ auto: { intro: true, recap: false, outro: false, preview: false } });
    S.userSeek(40); ok('a seek into the part on purpose: never auto-skipped (the button still offered)', !S.tick(40, p).auto && S.tick(41, p).mode === 'float'); }
  { const { S } = mk(); const p = P({ auto: { intro: true, recap: false, outro: false, preview: false } });
    ok('not while scrubbing, not while paused', !S.tick(12, { ...p, scrubbing: true }).auto && !S.tick(12, { ...p, playing: false }).auto && !!S.tick(12, p).auto); }
  { const { S } = mk(); const p = P({ auto: { intro: false, recap: false, outro: true, preview: false } }); const v = S.tick(1301, p);
    ok('auto-skip of the credits with nothing after them: the next episode offered', v.auto && v.auto.offerNext === true && v.auto.to === 1390, v); }
  { const { S } = mk(); const v = S.tick(12, { ...P(), prefs: modes({ buttons: false }) }); ok('the buttons off: none', v.mode === 'none'); }
  { // Sponsor stretches (chapters a video add-on marks) and silences, kinds of their own with their own choices.
    let n = 1000; const S = new M.SkipState(() => n);
    const sp = { kind: 'sponsor', start: 30, end: 60, source: 'chapters', confidence: 0.9, label: 'Sponsor' }; const si = { kind: 'silence', start: 80, end: 84, source: 'silence', confidence: 1 };
    S.setSegments([sp, si], 120);
    const b = S.tick(31, P()); ok('a sponsor stretch: a button by default, carrying its words', b.mode === 'float' && b.seg.kind === 'sponsor' && b.seg.label === 'Sponsor');
    ok('…«off»: nothing', S.tick(32, P({ mode: { sponsor: 'off' } })).mode === 'none');
    const S2 = new M.SkipState(() => n); S2.setSegments([sp, si], 120); const a = S2.tick(31, P({ mode: { sponsor: 'auto' } }));
    ok('…«auto»: skipped to its end, with a toast (not quiet)', a.auto && a.auto.kind === 'sponsor' && a.auto.to === 60 && a.auto.quiet === false, a);
    ok('a silence: nothing by default (no button ever)', S2.tick(81, P()).mode === 'none' && !S2.tick(81, P()).auto);
    const S3 = new M.SkipState(() => n); S3.setSegments([si], 120); S3.userSeek(81); const q = S3.tick(81, P({ mode: { silence: 'auto' } }));
    ok('…«Skip silences» on: jumped over quietly to 0.2 s before its end, once (even after a seek into it)', q.auto && q.auto.quiet && Math.abs(q.auto.to - 83.8) < 1e-9 && !S3.tick(81.5, P({ mode: { silence: 'auto' } })).auto, q); }
  { const { S } = mk(); ok('pressed: where it lands', S.press(segs[0]).to === 100); }

  // ---- in a browser
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip the browser part (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-skipbutton-'));
  let PROBE;
  try {
    fs.writeFileSync(path.join(MEDIA, 'meta.txt'), ';FFMETADATA1\n' + [[0, 5, 'Cold open'], [5, 35, 'Opening'], [35, 60, 'Part A'], [60, 70, '[SponsorBlock]: Sponsor'], [70, 120, 'Part B'], [120, 145, 'Ending'], [145, 150, 'Next Episode']].map(([a, b, tt]) => `[CHAPTER]\nTIMEBASE=1/1000\nSTART=${a * 1000}\nEND=${b * 1000}\ntitle=${tt}\n`).join(''));
    execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-f', 'lavfi', '-i', 'sine=frequency=440', '-i', path.join(MEDIA, 'meta.txt'), '-map_metadata', '2', '-map_chapters', '2', '-map', '0:v', '-map', '1:a', '-t', '150', '-c:v', 'libvpx', '-b:v', '60k', '-g', '5', '-c:a', 'libopus', '-b:a', '16k', path.join(MEDIA, 'ep.webm')]);
    PROBE = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_chapters', '-show_format', path.join(MEDIA, 'ep.webm')]).toString());
  } catch (e) { console.log('ffmpeg not available — skipped the browser part'); end(); return; }
  fs.writeFileSync(path.join(MEDIA, 'ep.srt'), '1\n00:00:01,000 --> 00:02:29,000\nA subtitle line long enough to reach across the lower part of the picture\n');
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.srt': 'text/plain' };
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''); const type = MIME[path.extname(f)] || 'application/octet-stream';
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1, 'access-control-allow-origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size, 'access-control-allow-origin': '*' }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`; const outside = [];
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] }); const errors = [];
  const page = async (kind, lang, settings = {}) => {
    const ctx = await br.newContext({ viewport: kind === 'pc' ? { width: 1280, height: 800 } : { width: 412, height: 860 }, colorScheme: 'dark' }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${kind} ${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => { outside.push(r.request().url()); return r.fulfill({ status: 404, body: '' }); });
    await p.addInitScript(([k, l, st, probe]) => {
      const http = async (o) => { const r = await fetch(o.url); const tx = await r.text(); return { status: r.status, url: o.url, headers: {}, body: o.binary ? btoa(unescape(encodeURIComponent(tx))) : tx }; };
      window.__padA = false; const pad = { id: 'test pad', mapping: 'standard', connected: true, get buttons() { return [{ pressed: window.__padA, value: window.__padA ? 1 : 0 }]; }, axes: [] };
      Object.defineProperty(navigator, 'getGamepads', { value: () => [pad], configurable: true });
      if (k === 'pc') { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, ffprobe: async () => probe, http }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) }); }
      else {
        const plugin = new Proxy({ addListener: () => ({ remove: () => undefined }), list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/sdcard/Download' }), mpvAvailable: async () => ({ available: false }), ffprobe: async () => ({ json: JSON.stringify(probe) }), httpRequest: http },
          { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
        window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
      }
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 2 })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', ...st })); }
    }, [kind, lang, settings, PROBE]);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    return { p, ctx };
  };
  const play = async (p, cue = true) => {
    for (let i = 0; i < 5; i++) { await p.evaluate((b) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `${b}/media/ep.webm`, name: 'Show · Episode 3', path: '/shows/ep.webm', subs: [`${b}/media/ep.srt`] } })), BASE); if (await p.waitForSelector('.kt-player video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForFunction(() => document.querySelector('.kt-player')?.dataset.segments === '4', null, { timeout: 15000 }).catch(() => undefined);
    if (cue) await p.waitForSelector('.kt-subs .kt-cue', { timeout: 8000 }).catch(() => undefined);
  };
  const now = (p) => p.evaluate(() => document.querySelector('.kt-video').currentTime);
  const seek = (p, s) => p.evaluate((x) => { const v = document.querySelector('.kt-video'); v.currentTime = x; void v.play(); }, s);
  const visible = (p) => p.evaluate(() => { const b = document.querySelector('.kt-skipseg'); return !!b && !b.hidden && b.getBoundingClientRect().height > 0; });
  const rect = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom, h: r.height }; }, sel);
  // (The controls shown: on a computer by the mouse moved over the picture — its volume keys show a card of their own,
  // not the controls (Harbor's) —; on a phone by the volume up and back down.)
  const showControls = async (p, kind) => { if (kind === 'pc') { await p.mouse.move(600, 300); await p.mouse.move(640, 320); } else { await p.keyboard.press('ArrowUp'); await p.keyboard.press('ArrowDown'); } };
  const apart = (a, b) => !a || !b || a.r <= b.l || b.r <= a.l || a.b <= b.t || b.b <= a.t;

  for (const [kind, lang] of [['pc', 'en'], ['pc', 'ar'], ['phone', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar';
    const { p, ctx } = await page(kind, lang); await play(p);
    ok(`${tag}: the file's chapters became 4 parts (intro, a sponsor stretch, credits, preview)`, (await p.evaluate(() => document.querySelector('.kt-player')?.dataset.segments)) === '4');
    await seek(p, 6); await p.evaluate(() => document.querySelector('.kt-video').play()); await sleep(1200);
    const label = await p.$eval('.kt-skipseg', (b) => b.textContent).catch(() => null);
    ok(`${tag}: entering the intro → the button «${ar ? 'تخطّي المقدمة' : 'Skip intro'}»`, (await visible(p)) && label === (ar ? 'تخطّي المقدمة' : 'Skip intro'), label);
    // (With the controls showing, and then hidden: never over them; hidden, never over the subtitle, which never moves.)
    // (The controls shown by a key — the volume up and back down; «T», used here before, is the subtitles' own key now and
    // would take the line away.)
    await showControls(p, kind); await sleep(350);
    const withControls = { btn: await rect(p, '.kt-skipseg'), bar: await rect(p, '.kt-bottom'), cue: await rect(p, '.kt-subs:not(.top) .kt-cue'), hidden: await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')) };
    ok(`${tag}: controls shown: clear of them (the subtitle stays at its place — 0.27.1 —, shown over or under it as it falls)`, !withControls.hidden && !!withControls.cue && apart(withControls.btn, withControls.bar), withControls);
    ok(`${tag}: tall enough to touch (≥ ${kind === 'pc' ? 40 : 48} px)`, withControls.btn && withControls.btn.h >= (kind === 'pc' ? 40 : 48), withControls.btn);
    const side = await p.evaluate(() => { const r = document.querySelector('.kt-skipseg').getBoundingClientRect(); return { l: r.left, r: innerWidth - r.right }; });
    ok(`${tag}: at the end side (${ar ? 'left' : 'right'})`, ar ? side.l < side.r : side.r < side.l, side);
    await shot(p, `P07-skip-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`);
    await sleep(2600); const hiddenUi = { btn: await rect(p, '.kt-skipseg'), cue: await rect(p, '.kt-subs:not(.top) .kt-cue'), ui: await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui')) };
    ok(`${tag}: controls hidden: the subtitle above it`, !!hiddenUi.cue && hiddenUi.ui && apart(hiddenUi.btn, hiddenUi.cue), hiddenUi);
    ok(`${tag}: the subtitle did not move when the controls hid (0.27.1)`, !!hiddenUi.cue && Math.abs(hiddenUi.cue.b - withControls.cue.b) < 0.5, [withControls.cue, hiddenUi.cue]);
    if (kind === 'pc') { await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('Enter'); }
    else await p.$eval('.kt-skipseg', (b) => b.click());
    await sleep(500); const at = await now(p);
    ok(`${tag}: ${kind === 'pc' ? 'Enter' : 'a tap'} → the intro's end (35 s)`, at >= 34.5 && at < 40, at);
    // (A chapter marked with the sponsor-segment convention: its own button, with its words.)
    await seek(p, 61); await sleep(1200); const sl = await p.$eval('.kt-skipseg', (b) => (b.hidden ? null : b.textContent)).catch(() => null);
    ok(`${tag}: a sponsor chapter → «${ar ? 'تخطّي الرعاية' : 'Skip sponsor'} · Sponsor»`, sl === `${ar ? 'تخطّي الرعاية' : 'Skip sponsor'} · Sponsor`, sl);
    // (A gamepad's A, in the credits.)
    await seek(p, 122); await sleep(1200);
    const cl = await p.$eval('.kt-skipseg', (b) => (b.hidden ? null : b.textContent)).catch(() => null);
    ok(`${tag}: the credits → «${ar ? 'تخطّي شارة النهاية' : 'Skip credits'}»`, cl === (ar ? 'تخطّي شارة النهاية' : 'Skip credits'), cl);
    await p.evaluate(() => { window.__padA = true; }); await sleep(400); await p.evaluate(() => { window.__padA = false; }); await sleep(400);
    const at2 = await now(p); ok(`${tag}: a gamepad's A → the credits' end (145 s)`, at2 >= 144.5 && at2 < 149, at2);
    // («Undo skip» after a pressed skip: back to where it was pressed; not skipped by itself after.)
    await seek(p, 8); await sleep(1200); const pressAt = await now(p);
    if (kind === 'pc') { await p.evaluate(() => document.activeElement?.blur?.()); await p.keyboard.press('Enter'); } else await p.$eval('.kt-skipseg', (b) => b.click());
    await sleep(500); const undoShown = await p.evaluate(() => { const u = document.querySelector('.kt-skipundo'); const r = u && !u.hidden ? u.getBoundingClientRect() : null; return r ? { text: u.textContent, h: r.height, l: r.left, r: innerWidth - r.right } : null; });
    ok(`${tag}: a pressed skip → «${ar ? 'تراجع عن التخطّي' : 'Undo skip'}» at the end side, ≥ ${kind === 'pc' ? 40 : 48} px`, !!undoShown && undoShown.text === (ar ? 'تراجع عن التخطّي' : 'Undo skip') && undoShown.h >= (kind === 'pc' ? 40 : 48) && (ar ? undoShown.l < undoShown.r : undoShown.r < undoShown.l), undoShown);
    await shot(p, `P07-undo-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`);
    if (kind === 'pc') await p.keyboard.press('Shift+K'); else await p.$eval('.kt-skipundo', (b) => b.click());
    await sleep(700); const ub = await now(p);
    ok(`${tag}: ${kind === 'pc' ? 'Shift+K' : 'Undo skip'} → back where it was pressed (${pressAt.toFixed(1)} s), the button again, the pill gone`, ub >= pressAt - 0.5 && ub < pressAt + 2.5 && (await visible(p)) && (await p.$eval('.kt-skipundo', (u) => u.hidden)), ub);
    if (kind === 'pc' && lang === 'en') {
      // (After 10 s with the controls hidden it stays, quiet; its X puts it away; the controls bring it back.)
      await seek(p, 6); await sleep(1000); ok('pc en: in the intro again → shown', await visible(p));
      await sleep(11500); const still = (await visible(p)) && (await p.evaluate(() => document.querySelector('.kt-player').classList.contains('hide-ui'))) && (await p.$eval('.kt-skipseg', (b) => b.classList.contains('tucked')));
      ok('pc en: after ~10 s with the controls hidden it stays (quiet) while the part lasts', still);
      await p.$eval('.kt-skipseg-x', (b) => b.click()); await sleep(400);
      ok('pc en: its X puts it away', !(await visible(p)));
      await showControls(p, 'pc'); await sleep(400);
      ok('pc en: the controls shown → it is there, tucked into them', (await visible(p)) && (await p.$eval('.kt-skipseg', (b) => b.classList.contains('tucked'))));
      await sleep(4500); ok('pc en: «Undo skip» gone after 4 s', await p.$eval('.kt-skipundo', (u) => u.hidden));
    }
    await ctx.close();
  }
  // ---- auto-skip: «Undo skip»; no auto-skip after a deliberate seek
  for (const [kind, lang] of [['pc', 'en'], ['phone', 'ar']]) {
    const tag = `${kind} ${lang}`; const ar = lang === 'ar';
    const { p, ctx } = await page(kind, lang, { playerSkip: { auto: { intro: true } } }); await play(p, false);
    await seek(p, 3.5); await sleep(2600);
    const t1 = await p.$eval('.kt-skipundo', (u) => (u.hidden ? null : u.textContent)).catch(() => null);
    const at = await now(p);
    ok(`${tag}: auto-skip on for intros → played into the intro, skipped to 35 s`, at >= 34.5, at);
    ok(`${tag}: «${ar ? 'تراجع عن التخطّي' : 'Undo skip'}» instead of a toast`, t1 === (ar ? 'تراجع عن التخطّي' : 'Undo skip') && !(await p.$('.toast')), t1);
    await shot(p, `P07-autoskip-${kind === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`);
    await p.$eval('.kt-skipundo', (b) => b.click()); await sleep(1500); const back = await now(p);
    ok(`${tag}: Undo → back where it was (the intro's start), and not skipped again`, back >= 5 && back < 9, back);
    ok(`${tag}: …the button offered there instead`, await visible(p));
    await ctx.close();
    const { p: q, ctx: c2 } = await page(kind, lang, { playerSkip: { auto: { intro: true } } }); await play(q, false);
    await sleep(600); await seek(q, 12); await sleep(2500); const at3 = await now(q);
    ok(`${tag}: a seek into the intro on purpose → not auto-skipped (still inside it)`, at3 >= 12 && at3 < 30, at3);
    ok(`${tag}: …the button offered`, await visible(q));
    await c2.close();
  }
  await br.close(); web.close(); fs.rmSync(MEDIA, { recursive: true, force: true });
  ok('no page errors', errors.length === 0, errors);
  ok('no service outside was asked (no address set)', outside.filter((u) => !/fonts|github/.test(u)).length === 0, outside.slice(0, 5));
  end();
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }
