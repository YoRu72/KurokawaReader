// node tests/pcsubpanel.cjs [--shots <dir>] — P8/P9 on a computer: the subtitle panel and the appearance bar, in
// English and Arabic (dark) and English light, 1280 × 720 (and 1920 × 1080 with --shots). A video with four subtitles
// beside it (two English, one Arabic, one styled), its name and episode known:
//   · the panel beside the subtitles button, 720 × 460, three columns (languages, variants, settings), no check box —
//     the one on marked by its dot —, every on/off a role="switch"; the match estimate per row (the same group and
//     episode ≥ 75 %, another release lower or «—»); «Better match» offered; the Arabic group from the rail;
//   · a row picked: that subtitle on screen; Shift+V: the one before; the size stepper: the lines grow at once;
//   · the grip: → widens it by 24 px, kept when it opens again; Home back to 720;
//   · the search inside it: the show's words and episode filled in, the «no sources» state said;
//   · the sync menu: Live sync opens the card, «Heard now» moves the delay, Cancel puts it back; Z: the sync pill;
//   · the appearance bar: dropped at the top, a swatch (no yellow) recolours the lines, a look applied resizes them,
//     the advanced menu (with text opacity and box colour) aligns them left, its switches are role="switch", Escape closes the menu then the bar;
//   · Arabic: the panel's words right to left, its columns mirrored (the languages on the right), the seek bar left to right;
//   · the 0–9 marks while 9 is held do not sit under the A/B strip.
// KT_MEDIA=<dir> serves placeholder.webm and the Sintel subtitles from there instead (screenshots).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const jassubHere = fs.existsSync(path.join(DIST, 'assets', 'jassub', 'jassub-worker.wasm'));
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
const MEDIA = process.env.KT_MEDIA; const CLIP = MEDIA ? path.join(MEDIA, 'placeholder.webm') : path.join(__dirname, 'fixtures', 'clip-320x180.webm');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 420000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nd = (x) => String(x ?? '').replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
const srt = (lines) => lines.map((l, i) => `${i + 1}\n00:00:${String(i * 2).padStart(2, '0')},100 --> 00:00:${String(i * 2 + 1).padStart(2, '0')},900\n${l}\n`).join('\n');
const ass = (lines) => `[Script Info]\nPlayResX: 640\nPlayResY: 360\n\n[V4+ Styles]\nFormat: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding\nStyle: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2,1,2,10,10,14,1\n\n[Events]\nFormat: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text\n${lines.map((l, i) => `Dialogue: 0,0:00:${String(i * 2).padStart(2, '0')}.10,0:00:${String(i * 2 + 1).padStart(2, '0')}.90,Default,,0,0,0,,${l}`).join('\n')}\n`;
const N = Array.from({ length: 15 }, (_, i) => i + 1);
const SUBS = MEDIA ? Object.fromEntries(fs.readdirSync(MEDIA).filter((f) => /\.(srt|ass)$/.test(f)).map((f) => [f, fs.readFileSync(path.join(MEDIA, f), 'utf8')])) : {
  'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.en.srt': srt(N.map((n) => `Line ${n} of the first English`)),
  'Harbour.Lights.S01E01.720p.BluRay.x264.en.sdh.srt': srt(N.map((n) => `[WAVES] Line ${n} for the deaf`)),
  'Harbour.Lights.S01E01.WEBRip.ar.srt': srt(N.map((n) => `السطر ${n} بالعربية`)),
  'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.styled.en.ass': ass(N.map((n) => `Styled line ${n}`)),
};
const NAME = MEDIA ? 'Sintel.S01E09.1080p.CR.WEB-DL-VARYG.mkv' : 'Harbour.Lights.S01E01.1080p.WEB-DL-FLUX.mkv';
const META = MEDIA ? { title: 'Sintel', season: 1, episode: 9 } : { title: 'Harbour Lights', season: 1, episode: 1 };

(async () => {
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    if (p.startsWith('/subs/')) { const b = SUBS[p.slice(6)]; if (b === undefined) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8', 'access-control-allow-origin': '*' }); res.end(b); return; }
    const f = p === '/clip' ? CLIP : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm', '.woff2': 'font/woff2', '.wasm': 'application/wasm' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (m && /^video/.test(type)) { const a = Number(m[1]); const b = m[2] ? Number(m[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'accept-ranges': 'bytes', 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0); const port = web.address().port; const base = `http://127.0.0.1:${port}`;
  const br = await chromium.launch();
  const runs = SHOTS ? [['en', 'dark', 1280, 720], ['ar', 'dark', 1280, 720], ['en', 'light', 1280, 720], ['en', 'dark', 1920, 1080], ['ar', 'dark', 1920, 1080]] : [['en', 'dark', 1280, 720], ['ar', 'dark', 1280, 720], ['en', 'light', 1280, 720]];
  for (const [lang, theme, W, H] of runs) {
    const T = `${lang} ${theme} ${W}:`; const full = theme === 'dark' && W === 1280;
    const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await sleep(350); await p.screenshot({ path: path.join(SHOTS, `${name}-${W}-${lang}-${theme}.png`) }); };
    const ctx = await br.newContext({ viewport: { width: W, height: H }, colorScheme: theme });
    await ctx.route('**/*', (r) => (r.request().url().startsWith(base) ? r.continue() : r.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, theme]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme, settingsLayout: 'list', playerPauseOverlay: false, subLangs: ['en', 'ar'] })); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const fetchHttp = async (o) => { const r = await fetch(o.url, { method: o.method || 'GET', headers: o.headers, body: o.body }); const b = new Uint8Array(await r.arrayBuffer()); let s = ''; for (const x of b) s += String.fromCharCode(x); return { status: r.status, url: o.url, headers: {}, body: o.binary ? btoa(s) : new TextDecoder().decode(b) }; };
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d', http: fetchHttp });
    }, [lang, theme]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}/#/`); await sleep(900);
    await p.evaluate(([url, name, subs, meta]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url, name, subs, meta } })), [`${base}/clip`, NAME, Object.keys(SUBS).map((f) => `${base}/subs/${f}`), META]);
    await p.waitForSelector('.kt-player.pcx video', { timeout: 15000 });
    await p.waitForFunction(() => document.querySelector('.kt-player video')?.readyState >= 2, null, { timeout: 15000 }).catch(() => undefined);
    await p.evaluate((t) => { const v = document.querySelector('.kt-player video'); v.pause(); v.currentTime = t; }, MEDIA ? 8.5 : 2.5);
    await sleep(2500);
    const wake = async () => { await p.mouse.move(W / 2, H / 3); await p.mouse.move(W / 2 + 20, H / 3 + 20); await sleep(250); };
    const openPanel = async () => { await wake(); await p.evaluate(() => (document.querySelector('[data-ctl="subs-menu"]') ?? document.querySelector('[data-ctl="subs"]'))?.click()); await p.waitForSelector('.pcx-subpanel', { timeout: 5000 }).catch(() => undefined); await sleep(400); };
    await openPanel();
    const g = await p.evaluate(() => {
      const pop = document.querySelector('.pcx-subpanel'); if (!pop) return null; const r = pop.getBoundingClientRect(); const cols = ['.pcx-sp-rail', '.pcx-sp-mid', '.pcx-sp-side'].map((s) => pop.querySelector(s).getBoundingClientRect());
      const rows = [...pop.querySelectorAll('.pcx-sp-row')].map((x) => ({ t: x.querySelector('.pcx-track-title').dataset.raw, pct: x.querySelector('.pcx-sp-est span:last-child').textContent, on: x.classList.contains('sel') }));
      return { w: Math.round(r.width), h: Math.round(r.height), right: Math.round(innerWidth - r.right), dir: pop.getAttribute('dir'), cols: cols.map((c) => [Math.round(c.left), Math.round(c.width)]), checks: pop.querySelectorAll('input[type=checkbox]').length, switches: [...pop.querySelectorAll('[role=switch]')].length, nonSwitchToggles: [...pop.querySelectorAll('[aria-checked]')].filter((x) => x.getAttribute('role') !== 'switch').length,
        rows, langs: [...pop.querySelectorAll('.pcx-sp-lang')].map((b) => b.textContent), better: pop.querySelector('.pcx-sp-better')?.textContent ?? null };
    });
    ok(`${T} the panel opens beside the button, 720 × 460, 56 px from the right`, !!g && g.w === Math.min(720, W - 72) && g.h === 460 && g.right === 56, g && { w: g.w, h: g.h, right: g.right });
    ok(`${T} three columns, no check box, every on/off a switch`, !!g && g.cols.every((c) => c[1] > 60) && g.checks === 0 && g.switches >= 3 && g.nonSwitchToggles === 0, g && { cols: g.cols, checks: g.checks, sw: g.switches, other: g.nonSwitchToggles });
    if (!MEDIA) {
      const pct = (re) => { const r = g?.rows.find((x) => re.test(x.t)); return r ? r.pct : null; };
      ok(`${T} the match estimate: same group and episode ≥ 75 %, another release lower or «—»`, !!g && Number(nd(pct(/FLUX\.en\.srt/)).replace('%', '')) >= 75 && (pct(/BluRay/) === '—' || Number(nd(pct(/BluRay/)).replace('%', '')) < 75), g?.rows);
    }
    ok(`${T} the rail lists the languages (English and Arabic)`, !!g && g.langs.length >= 2, g?.langs);
    if (lang === 'ar') {
      const m = await p.evaluate(() => { const pop = document.querySelector('.pcx-subpanel'); const rl = pop.querySelector('.pcx-sp-rail').getBoundingClientRect(); const sd = pop.querySelector('.pcx-sp-side').getBoundingClientRect(); const st = [...pop.querySelectorAll('.pcx-sp-size .pcx-sp-step')].map((b) => b.getBoundingClientRect().left); return { rail: rl.left > sd.left, minusRight: st[0] > st[1], seek: getComputedStyle(document.querySelector('.kt-player .kt-bottom') ?? document.body).direction }; });
      ok(`${T} Arabic: the languages on the right, the steppers mirrored (− on the right), the bottom bar left to right`, g?.dir === 'rtl' && m.rail && m.minusRight && m.seek === 'ltr', { dir: g?.dir, ...m });
    }
    await shot(p, 'panel');
    // ---- a row picked; the size stepper live
    const before = await p.evaluate(() => ({ cue: document.querySelector('.kt-subs .kt-cue')?.textContent ?? '', size: parseFloat(getComputedStyle(document.querySelector('.kt-subs .kt-cue') ?? document.body).fontSize) }));
    await p.evaluate(() => { const r = [...document.querySelectorAll('.pcx-sp-row')].find((x) => !x.classList.contains('sel') && /\.srt$/.test(x.querySelector('.pcx-track-title').dataset.raw)); r?.querySelector('.pcx-sp-pick').click(); });
    await sleep(700);
    const picked = await p.evaluate(() => ({ cue: document.querySelector('.kt-subs .kt-cue')?.textContent ?? '', sel: document.querySelector('.pcx-sp-row.sel .pcx-track-title')?.textContent, open: !!document.querySelector('.pcx-subpanel') }));
    ok(`${T} a row picked: its dot, its lines on screen, the panel still open`, !!picked.sel && picked.open && picked.cue !== before.cue, { before: before.cue, picked });
    await p.evaluate(() => document.querySelectorAll('.pcx-sp-size .pcx-sp-step')[1]?.click()); await p.evaluate(() => document.querySelectorAll('.pcx-sp-size .pcx-sp-step')[1]?.click()); await sleep(300);
    const grew = await p.evaluate(() => parseFloat(getComputedStyle(document.querySelector('.kt-subs .kt-cue') ?? document.body).fontSize));
    ok(`${T} the size stepper: the lines grow at once (no reopen)`, grew > before.size || grew > 0 && before.size === 0, [before.size, grew]);
    // (Delay + pressed, then the button replaced under the finger — as a redraw does —: no step runs on by itself.)
    const hd0 = await p.evaluate(() => { const b = document.querySelectorAll('.pcx-sp-delay .pcx-sp-step')[1]; b.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })); b.replaceWith(b.cloneNode(true)); return document.querySelector('.kt-player')._kt?.subDelay ?? null; });
    await sleep(900); const hd1 = await p.evaluate(() => document.querySelector('.kt-player')._kt?.subDelay ?? null);
    ok(`${T} delay + held, the button replaced while pressed: the delay does not run on`, hd0 === hd1, [hd0, hd1]);
    // ---- the second subtitle's place: top, above, or its own place with its slider (as the phone's dualRows.ts)
    { const setSel = (sel, v) => p.evaluate(([sel, v]) => { const s = document.querySelector(sel); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); }, [sel, v]);
      await setSel('.pcx-sp-two select', 'ar'); await sleep(250); await setSel('.pcx-sp-twoplace select', 'pos'); await sleep(250);
      await p.evaluate(() => { const r = document.querySelector('.pcx-sp-twopos input[type="range"]'); if (r) { r.value = '40'; r.dispatchEvent(new Event('input', { bubbles: true })); } }); await sleep(250);
      const tp = await p.evaluate(() => { const s = document.querySelector('.pcx-sp-twoplace select'); const r = document.querySelector('.pcx-sp-twopos input[type="range"]'); const pl = document.querySelector('.kt-player');
        return { opts: s ? [...s.options].map((o) => o.value) : [], val: s?.value, slider: !!r, min: r?.min, max: r?.max, out: document.querySelector('.pcx-sp-twopos .pcx-am-val')?.textContent, sub2: pl?.dataset.sub2, pos: getComputedStyle(pl).getPropertyValue('--sub2-pos').trim(), kept: JSON.parse(localStorage.getItem('kt.player.subs.v1') || '{}').second }; });
      ok(`${T} the second subtitle's place: top · above · its own place; «own place» shows as chosen with its slider (0–150), the line moved there at once`, tp.opts.join() === 'top,above,pos' && tp.val === 'pos' && tp.slider && tp.min === '0' && tp.max === '150' && nd(tp.out) === '40%' && tp.sub2 === 'pos' && Math.abs(parseFloat(tp.pos) - 0.4) < 0.001 && tp.kept?.place === 'pos' && tp.kept?.pos === 40, tp);
      await shot(p, 'secondpos');
      await setSel('.pcx-sp-twoplace select', 'top'); await sleep(200);
      ok(`${T} back at the top: the slider gone`, await p.evaluate(() => !document.querySelector('.pcx-sp-twopos') && document.querySelector('.kt-player').dataset.sub2 === 'top'));
      await setSel('.pcx-sp-two select', ''); await sleep(200); }
    // ---- the grip
    if (full) {
      await p.focus('.pcx-sp-grip'); await p.keyboard.press('ArrowRight'); await sleep(150);
      const w1 = await p.evaluate(() => Math.round(document.querySelector('.pcx-subpanel').getBoundingClientRect().width));
      await p.keyboard.press('Escape'); await sleep(200); await openPanel();
      const w2 = await p.evaluate(() => Math.round(document.querySelector('.pcx-subpanel').getBoundingClientRect().width));
      await p.focus('.pcx-sp-grip'); await p.keyboard.press('Home'); await sleep(150);
      const w3 = await p.evaluate(() => Math.round(document.querySelector('.pcx-subpanel').getBoundingClientRect().width));
      ok(`${T} the grip: → 24 px wider, kept when it opens again, Home back to 720`, w1 === 744 && w2 === 744 && w3 === 720, [w1, w2, w3]);
      // ---- the search inside
      await p.evaluate(() => document.querySelector('.pcx-sp-fbtn[data-act="find"]').click()); await p.waitForSelector('.pcx-sp-search input[type=search]', { timeout: 5000 }).catch(() => undefined); await sleep(400);
      const sv = await p.evaluate(() => ({ q: document.querySelector('.pcx-sp-search input[type=search]')?.value, ep: document.querySelectorAll('.pcx-sp-search .pcx-sp-num')[1]?.value }));
      await p.evaluate(() => document.querySelector('.pcx-sp-sform button[type=submit]').click()); await sleep(500);
      const st = await p.evaluate(() => document.querySelector('.pcx-sp-search .pcx-sp-line')?.textContent ?? '');
      ok(`${T} search: the show and episode filled in; no sources said plainly`, sv.q === META.title && nd(sv.ep) === String(META.episode) && st.length > 5, { sv, st });
      await shot(p, 'search');
      await p.evaluate(() => document.querySelector('.pcx-sp-fbtn[data-act="find"]').click()); await sleep(200);
    }
    // ---- the sync menu → live sync
    await p.evaluate(() => document.querySelector('.pcx-sp-syncbtn').click()); await sleep(200);
    const menu = await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-mi')].map((b) => ({ t: b.textContent, d: b.disabled })));
    ok(`${T} the sync menu: Live sync (guided), Auto sync, Manual offset, Line up with another subtitle`, menu.length === 4 && !menu[0].d && !menu[3].d, menu);
    await shot(p, 'syncmenu');
    // ---- (S19) Manual offset: the bar over the picture; +0.5 +0.5 → +1.00 s, Done keeps it; −0.1 then Discard → back to +1.00
    const kd = () => p.evaluate(() => document.querySelector('.kt-player')._kt?.subDelay ?? null);
    await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[2].click()); await p.waitForSelector('.kt-player .kt-syncbar', { timeout: 3000 }).catch(() => undefined); await sleep(200);
    const bar0 = await p.evaluate(() => { const b = document.querySelector('.kt-syncbar'); if (!b) return null; const r = b.getBoundingClientRect(); return { dir: b.getAttribute('dir'), top: Math.round(r.top), mid: Math.round(r.left + r.width / 2), panel: !!document.querySelector('.pcx-subpanel'), steps: b.querySelectorAll('.kt-sb-step').length, live: !!b.querySelector('.kt-sb-live') }; });
    ok(`${T} Manual offset: the bar at the top middle, left to right even in Arabic, four steps and Live sync, the panel closed`, !!bar0 && bar0.dir === 'ltr' && bar0.top >= 60 && bar0.top <= 80 && Math.abs(bar0.mid - W / 2) < 4 && bar0.steps === 4 && bar0.live && !bar0.panel, bar0);
    const d0 = await kd(); await p.click('.kt-syncbar .kt-sb-step:nth-of-type(4)'); await p.click('.kt-syncbar .kt-sb-step:nth-of-type(4)'); await sleep(350);
    const bar1 = await p.evaluate(() => ({ v: document.querySelector('.kt-sb-v').textContent, discard: !document.querySelector('.kt-sb-discard').hidden }));
    ok(`${T} +0.5 twice: one second later, said on the bar, Discard offered`, Math.abs((await kd()) - d0 - 1) < 1e-9 && /1[.,٫]00|١[.,٫]٠٠/.test(bar1.v) && bar1.discard, { d0, bar1 });
    await shot(p, 'syncbar');
    await p.click('.kt-syncbar .kt-sb-done'); await sleep(150); const d1 = await kd();
    await openPanel(); await p.evaluate(() => document.querySelector('.pcx-sp-syncbtn').click()); await sleep(150); await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[2].click()); await sleep(250);
    await p.click('.kt-syncbar .kt-sb-step:nth-of-type(2)'); await sleep(100); await p.click('.kt-syncbar .kt-sb-discard'); await sleep(200);
    ok(`${T} Done keeps it; Discard puts back where the bar opened (the bar gone)`, Math.abs(d1 - d0 - 1) < 1e-9 && Math.abs((await kd()) - d1) < 1e-9 && !(await p.$('.kt-syncbar')), { d0, d1 });
    // ---- (S12) Line up with another subtitle: several → chosen from the menu; lined up by structure (no sound), the verdict over the player (S23)
    await openPanel(); await p.evaluate(() => document.querySelector('.pcx-sp-syncbtn').click()); await sleep(150);
    await p.evaluate(() => document.querySelectorAll('.pcx-sp-mi')[3].click()); await sleep(200);
    const cands = await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-menu .pcx-sp-mi')].map((b) => b.textContent));
    ok(`${T} several subtitles to line up with: listed in the menu`, cands.length >= 2, cands);
    await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-menu .pcx-sp-mi')].find((b) => /\.srt/.test(b.textContent))?.click());
    await p.waitForSelector('.kt-player .kt-sv[data-phase="synced"]', { timeout: 4000 }).catch(() => undefined); await sleep(300);
    const sv = await p.evaluate(() => { const e = document.querySelector('.kt-sv'); return e ? { phase: e.dataset.phase, chip: e.querySelector('.kt-sv-chip').textContent, card: !e.querySelector('.kt-sv-card').hidden, thumbs: e.querySelectorAll('.kt-sv-thumb').length, dir: e.querySelector('.kt-sv-card').getAttribute('dir') } : null; });
    ok(`${T} lined up: the verdict over the player — «Lined up with …», the move, Looks right / Still off; the delay back to the file's own (0)`, !!sv && sv.phase === 'synced' && sv.card && sv.thumbs === 2 && Math.abs(await kd()) < 0.06 && sv.dir === (lang === 'ar' ? 'rtl' : 'ltr'), { sv, d: await kd() });
    await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-tools .pcx-pop-close')].pop()?.click()); await sleep(200); await shot(p, 'verdict');
    await p.evaluate(() => document.querySelector('.kt-sv-thumb.bad').click()); await sleep(150);
    const acts = await p.evaluate(() => [...document.querySelectorAll('.kt-sv-btn')].map((b) => b.textContent));
    await p.evaluate(() => [...document.querySelectorAll('.kt-sv-btn')].pop().click()); await sleep(200);
    ok(`${T} «Still off»: Try again, Sync manually, Undo — Undo puts the delay back`, acts.length === 3 && Math.abs((await kd()) - d1) < 1e-9 && !(await p.$('.kt-sv')), { acts, d: await kd() });

    await openPanel(); await p.evaluate(() => document.querySelector('.pcx-sp-syncbtn').click()); await sleep(150);
    await p.evaluate(() => document.querySelector('.pcx-sp-mi').click()); await p.waitForSelector('.pcx-ls', { timeout: 3000 }).catch(() => undefined); await sleep(400);
    const ls = await p.evaluate(() => ({ rows: document.querySelectorAll('.pcx-ls-row').length, now: !!document.querySelector('.pcx-ls-row.now') }));
    await p.evaluate(() => { const r = [...document.querySelectorAll('.pcx-ls-row')].pop(); r?.querySelector('.pcx-sp-use').click(); }); await sleep(300);
    const lsv = await p.evaluate(() => document.querySelector('.pcx-ls-head .pcx-delay-v')?.textContent ?? '');
    ok(`${T} live sync: the lines around now listed, one marked; «Heard now» moves the delay`, ls.rows >= 3 && ls.now && /[1-9]/.test(nd(lsv)), { ls, lsv });
    await shot(p, 'livesync');
    // ---- (S6b) a line found by its words, «Jump to now», «Jump here», «Fix one section», «Save as a new subtitle»
    if (!MEDIA) {
      await p.fill('.pcx-ls-q', '12'); await sleep(350);
      const q = await p.evaluate(() => ({ rows: [...document.querySelectorAll('.pcx-ls-row')].map((r) => r.querySelector('.pcx-ls-text').textContent), marks: document.querySelectorAll('.pcx-ls-text mark').length, now: !document.querySelector('.pcx-ls-now').hidden }));
      ok(`${T} live sync search: only the lines with those words, marked, «Jump to now» offered`, q.rows.length >= 1 && q.rows.every((x) => /12/.test(x)) && q.marks >= 1 && q.now, q);
      await shot(p, 'livesync-search');
      const dl = await p.evaluate(() => document.querySelector('.kt-player')._kt.subDelay);
      await p.evaluate(() => document.querySelector('.pcx-ls-row .pcx-ls-jump').click()); await sleep(300);
      const jt = await p.evaluate(() => document.querySelector('.kt-player video').currentTime);
      ok(`${T} «Jump here»: the video where that line shows (line 12 at 22.1 s with the delay), the lines around now again`, Math.abs(jt - (22.1 + dl - 0.2)) < 0.3 && !(await p.$eval('.pcx-ls-q', (i) => i.value)), { jt, dl });
      await p.evaluate(() => document.querySelector('.pcx-ls-sec').click()); await sleep(100);
      const rowsIdx = await p.evaluate(() => [...document.querySelectorAll('.pcx-ls-row')].map((r) => Number(r.dataset.i)));
      const st0 = await p.evaluate(() => document.querySelector('.pcx-ls-state').textContent);
      await p.evaluate((i) => document.querySelector(`.pcx-ls-row[data-i="${i}"] .pcx-ls-text`).click(), rowsIdx[0]); await sleep(80);
      await p.evaluate((i) => document.querySelector(`.pcx-ls-row[data-i="${i}"] .pcx-ls-text`).click(), rowsIdx[2]); await sleep(300);
      const rng = await p.evaluate(() => document.querySelectorAll('.pcx-ls-row.range').length);
      await shot(p, 'livesync-section');
      await p.evaluate((i) => document.querySelector(`.pcx-ls-row[data-i="${i}"] .pcx-sp-use`).click(), rowsIdx[1]); await sleep(350);
      const sec = await p.evaluate(() => ({ reset: document.querySelector('.pcx-ls-reset').textContent, fixed: document.querySelectorAll('.pcx-ls-row.fixed').length, delay: document.querySelector('.kt-player')._kt?.subDelay }));
      ok(`${T} «Fix one section»: first and last line tapped (three lines marked), «Heard now» inside it fixes only those (the count said), previewed with no delay`, /[a-z\u0600-\u06ff]/i.test(st0) && rng === 3 && sec.fixed === 3 && /[1١]/.test(sec.reset) && sec.delay === 0, { rng, sec, st0 });
    }
    if (await p.$('.pcx-ls')) { await p.keyboard.press('Escape'); await sleep(250); }
    const lsGone = await p.evaluate(() => !document.querySelector('.pcx-ls'));
    ok(`${T} live sync: Escape cancels (the card gone)`, lsGone);
    // ---- the pill
    await p.keyboard.press('KeyZ'); await sleep(250);
    const pill = await p.evaluate(() => { const e = document.querySelector('.pcx-offset.on'); return e ? { t: e.textContent, pos: e.dataset.pos } : null; });
    ok(`${T} Z: the sync pill «… ms» at the bottom`, !!pill && /ms/.test(pill.t) && pill.pos === 'bottom', pill);
    await shot(p, 'pill');
    await p.keyboard.press('KeyX'); await sleep(1900);
    // ---- Shift+V
    const cur0 = await p.evaluate(() => document.querySelector('.kt-subs .kt-cue')?.textContent ?? '');
    await p.keyboard.press('Shift+KeyV'); await sleep(700);
    const cur1 = await p.evaluate(() => document.querySelector('.kt-subs .kt-cue')?.textContent ?? '');
    ok(`${T} Shift+V: the subtitle before`, cur1 !== cur0, [cur0, cur1]);
    // ---- the appearance bar
    await openPanel(); await p.evaluate(() => document.querySelector('.pcx-sp-tools .pcx-pop-close').click()); await p.waitForSelector('.pcx-sb', { timeout: 3000 }).catch(() => undefined); await sleep(300);
    const bar = await p.evaluate(() => { const b = document.querySelector('.pcx-sb'); if (!b) return null; const r = b.getBoundingClientRect(); return { top: Math.round(r.top), role: b.getAttribute('role'), sw: [...b.querySelectorAll('.pcx-sb-sw')].map((s) => s.dataset.c), panel: !!document.querySelector('.pcx-subpanel') }; });
    const yellow = (c) => { const n = parseInt(c.slice(1), 16); const r = n >> 16, gg = (n >> 8) & 255, b = n & 255; return r > 200 && gg > 180 && b < 140; };
    ok(`${T} the appearance bar: a toolbar 68 px down, the panel closed, five swatches and none yellow`, !!bar && bar.top >= 60 && bar.top <= 80 && bar.role === 'toolbar' && !bar.panel && bar.sw.length === 5 && !bar.sw.some(yellow), bar);
    await p.evaluate(() => document.querySelector('.pcx-sb-sw[data-c="#93c5fd"]').click()); await sleep(250);
    const col = await p.evaluate(() => ({ v: getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--sub-color').trim(), cue: getComputedStyle(document.querySelector('.kt-subs .kt-cue') ?? document.body).color }));
    ok(`${T} a swatch: the lines recoloured at once`, col.v === '#93c5fd' && /147, 197, 253/.test(col.cue), col);
    await shot(p, 'bar-srt');
    await p.evaluate(() => document.querySelectorAll('.pcx-sb-look')[1]?.click()); await sleep(250);
    const lk = await p.evaluate(() => ({ size: getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--sub-size').trim(), pressed: [...document.querySelectorAll('.pcx-sb-look[aria-pressed="true"]')].map((b) => b.textContent) }));
    ok(`${T} a look applied: its size, and it shows as the one in use`, lk.size === '125' && lk.pressed.length === 1, lk);
    await shot(p, 'looks');
    // (The size value's arrows size the lines only: the player's → (seek) and ↑ (volume) do not run too.)
    const ar0 = await p.evaluate(() => { document.querySelector('.pcx-sb-sizev').focus(); const v = document.querySelector('.kt-player video'); return { t: v.currentTime, vol: v.volume, size: getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--sub-size').trim() }; });
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowUp'); await sleep(200);
    const ar1 = await p.evaluate(() => { const v = document.querySelector('.kt-player video'); return { t: v.currentTime, vol: v.volume, size: getComputedStyle(document.querySelector('.kt-player')).getPropertyValue('--sub-size').trim() }; });
    ok(`${T} the size value's arrows: the lines 10 % larger, no seek, the volume as it was`, Number(ar1.size) === Number(ar0.size) + 10 && Math.abs(ar1.t - ar0.t) < 3 && ar1.vol === ar0.vol, { ar0, ar1 });
    await p.evaluate(() => document.querySelector('.pcx-sb-adv').click()); await sleep(250);
    const adv = await p.evaluate(() => ({ switches: [...document.querySelectorAll('.pcx-sb-advmenu [role=switch]')].length, rows: document.querySelectorAll('.pcx-sb-advmenu .pcx-sb-row').length, opacity: !!document.querySelector('.pcx-sb-advmenu .pcx-sb-opacity'), boxColor: !!document.querySelector('.pcx-sb-advmenu input[type=color].pcx-sb-boxcol') }));
    await p.evaluate(() => document.querySelectorAll('.pcx-sb-align button')[0].click()); await sleep(250);
    const al = await p.evaluate(() => ({ a: document.querySelector('.kt-player').dataset.subAlign, ai: getComputedStyle(document.querySelector('.kt-subs')).alignItems }));
    ok(`${T} the advanced menu: edge, thickness, position, align, spacing, justification, text and outline opacity, shadow offset; switches role="switch"; align left moves the lines`, adv.switches >= 3 && adv.rows >= 8 && adv.opacity && adv.boxColor && al.a === 'left' && (lang === 'ar' ? /end/ : /start/).test(al.ai), { adv, al });
    await shot(p, 'advanced');
    await p.evaluate(() => document.querySelectorAll('.pcx-sb-align button')[1].click()); await sleep(150);
    await p.keyboard.press('Escape'); await sleep(150); const menuGone = await p.evaluate(() => !document.querySelector('.pcx-sb-menu') && !!document.querySelector('.pcx-sb'));
    await p.keyboard.press('Escape'); await sleep(150); const barGone = await p.evaluate(() => !document.querySelector('.pcx-sb') && !!document.querySelector('.kt-player'));
    ok(`${T} Escape: the menu first, then the bar (the player stays)`, menuGone && barGone, [menuGone, barGone]);
    // ---- a styled subtitle: the bar's colour reaches it with «Override with my style»
    if (full) {
      await openPanel(); await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-lang')].find((b) => /English|الإنجليزية/.test(b.textContent))?.click()); await sleep(200);
      await p.evaluate(() => [...document.querySelectorAll('.pcx-sp-row')].find((x) => /\.ass$/.test(x.querySelector('.pcx-track-title').dataset.raw))?.querySelector('.pcx-sp-pick').click()); await sleep(2500);
      await p.keyboard.press('Escape'); await sleep(200); await openPanel(); await p.evaluate(() => document.querySelector('.pcx-sp-tools .pcx-pop-close').click()); await sleep(300);
      await p.evaluate(() => document.querySelector('.pcx-sb-adv').click()); await sleep(200);
      await p.evaluate(() => { const s = document.querySelector('.pcx-sb-override'); if (s?.getAttribute('aria-checked') === 'false') s.click(); }); await sleep(200);
      await p.evaluate(() => document.querySelector('.pcx-sb-sw[data-c="#fca5a5"]').click()); await sleep(900);
      // («Use my style» opens the styled track again with the reader's font (S10): the renderer back once the player says
      // again what the dialogue clears — data-ass-clear, gone while the track opens.)
      if (jassubHere) for (let i = 0; i < 60 && await p.evaluate(() => document.querySelector('.kt-player').dataset.assClear === undefined); i++) await sleep(200);
      const st = await p.evaluate(() => ({ canvas: !document.querySelector('.kt-player canvas')?.hidden, clear: document.querySelector('.kt-player').dataset.assClear, cue: document.querySelector('.kt-subs .kt-cue') ? [document.querySelector('.kt-subs .kt-cue').textContent, getComputedStyle(document.querySelector('.kt-subs .kt-cue')).color] : null }));
      // (No styled renderer in this build — jassub not installed —: the styled lines drawn plain take the colour.)
      if (jassubHere) ok(`${T} a styled subtitle drawn by the renderer, «Override with my style» on: drawn again by the renderer, restyled`, st.canvas && st.clear !== undefined, st);
      else ok(`${T} a styled subtitle (drawn plain: no renderer in this build) takes the colour at once`, !!st.cue && /Styled|Sintel|\S/.test(st.cue[0]) && /252, 165, 165/.test(st.cue[1]), st);
      await shot(p, 'bar-ass');
      await p.keyboard.press('Escape'); await sleep(150); await p.keyboard.press('Escape'); await sleep(150);
    }
    // ---- the 0–9 marks and the A/B strip
    if (W === 1280) {
      await wake(); if (!(await p.$('.kt-abpill'))) { await p.keyboard.press('Shift+KeyA'); await sleep(500); } await wake();
      await p.keyboard.down('Digit9'); await sleep(300);
      const ov = await p.evaluate(() => { const m = document.querySelectorAll('.pcx-jump-m')[9]?.getBoundingClientRect(); const s = document.querySelector('.kt-abpill')?.getBoundingClientRect(); if (!m || !s || !m.width || !s.width) return { m: !!m, s: !!s }; const hit = m.left < s.right && m.right > s.left && m.top < s.bottom && m.bottom > s.top; return { hit, m: [m.left, m.top, m.right, m.bottom].map(Math.round), s: [s.left, s.top, s.right, s.bottom].map(Math.round) }; });
      await shot(p, 'jump-ab'); await p.keyboard.up('Digit9');
      ok(`${T} the 0–9 marks and the A/B strip both seen (the 9 not under the strip)`, ov.hit === false, ov);
    }
    // ---- (S6b) «Save as a new subtitle» (last: the new track changes which one is on): «Synced (…) · name», chosen, no delay
    if (full && !MEDIA) {
      await wake(); await p.keyboard.press('Shift+KeyJ'); await p.waitForSelector('.pcx-ls', { timeout: 3000 }).catch(() => undefined); await sleep(300);
      await p.evaluate(() => document.querySelector('.pcx-ls-save').click()); await sleep(1500);
      const saved = await p.evaluate(() => ({ card: !!document.querySelector('.pcx-ls'), toast: [...document.querySelectorAll('.toast')].map((x) => x.textContent).join(' | '), delay: document.querySelector('.kt-player')._kt?.subDelay }));
      await openPanel(); const row = await p.evaluate(() => { const x = document.querySelector('.pcx-sp-row.sel .pcx-track-title'); return { raw: x?.dataset.raw ?? '', shown: x?.textContent ?? '' }; });
      ok(`${T} «Save as a new subtitle»: «Synced (…) · …» made, chosen (its row still says «Synced»), no delay; the card closed`, !saved.card && /\((SRT|ASS)\) · /.test(saved.toast) && /\((SRT|ASS)\) · .*\.(srt|ass)$/.test(row.raw) && /\((SRT|ASS)\) · /.test(row.shown) && saved.delay === 0, { saved, row });
      await shot(p, 'synced-track'); await p.keyboard.press('Escape'); await sleep(200);
    }
    ok(`${T} no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})();
