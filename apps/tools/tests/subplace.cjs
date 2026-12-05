// node tests/subplace.cjs [--shots <dir>] — PLY2 A: plain subtitles belong to the PICTURE. mpv path (the phone): the
// options sent make mpv keep plain text inside the video (sub-use-margins=no, sub-ass-force-margins=no — its default
// puts them in the black bars, i.e. at the bottom of an upright phone's screen, under the controls) and carry the
// user's Position as sub-pos, set again when it changes. Web path: a plain cue's box lies inside the video rectangle
// (±2 px) for a 16:9 video upright (412×915) and landscape (915×412), 4:3, 21:9, with the controls shown and hidden.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild'); const { execFileSync } = require('node:child_process'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 400000).unref();
globalThis.localStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'subplace-'));
const SRT = '1\n00:00:00,000 --> 00:00:30,000\nA plain line\n\n';
const vid = (w, h) => { const f = path.join(TMP, `v${w}x${h}.webm`); if (!fs.existsSync(f)) execFileSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', `color=c=0x336699:s=${w}x${h}:d=30:r=10`, '-c:v', 'libvpx', '-b:v', '50k', '-y', f]); return f; };

(async () => {
  try {
    const E = await load('player/engine.ts'); const P = await load('player/prefs.ts'); const O = await load('player/mpvOptions.ts');
    const x = E.mpvExtra({ ...P.DEFAULT_PREFS ?? P.defaultPrefs ?? {}, subPos: 100 });
    ok('mpv: plain subtitles kept in the picture (sub-use-margins=no)', x['sub-use-margins'] === 'no', x);
    ok('mpv: no forced margins for ASS (sub-ass-force-margins=no)', x['sub-ass-force-margins'] === 'no', x);
    ok('mpv: the Position as sub-pos (100 → 100, 80 → 80)', x['sub-pos'] === '100' && E.mpvExtra({ ...(P.DEFAULT_PREFS ?? {}), subPos: 80 })['sub-pos'] === '80', x['sub-pos']);
    ok('mpv: these are open options the phone takes (and resets per file)', ['sub-use-margins', 'sub-ass-force-margins', 'sub-pos'].every((k) => k in O.MPV_OPEN_OPTIONS), Object.keys(O.MPV_OPEN_OPTIONS));
  } catch (e) { ok('mpv: modules', false, String(e.message).slice(0, 300)); }

  let hasFfmpeg = true; try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); } catch { hasFfmpeg = false; }
  if (!hasFfmpeg) { console.log('skip web geometry: no ffmpeg'); }
  else {
    const files = { '16x9': vid(320, 180), '4x3': vid(320, 240), '21x9': vid(420, 180) };
    const web = http.createServer((req, res) => {
      let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
      if (p === '/sub.srt') { res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end(SRT); return; }
      const m = /^\/v\/(.+)\.webm$/.exec(p); const f = m ? files[m[1]] : path.join(DIST, p);
      if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
    }).listen(0); const port = web.address().port; const br = await chromium.launch();
    for (const [vp, ar] of [[[412, 915], '16x9'], [[915, 412], '16x9'], [[412, 915], '4x3'], [[412, 915], '21x9'], [[915, 412], '21x9']]) {
      const ctx = await br.newContext({ viewport: { width: vp[0], height: vp[1] }, colorScheme: 'dark' });
      await ctx.addInitScript(() => { if (sessionStorage.getItem('s')) return; sessionStorage.setItem('s', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang: 'en', uiMode: 'dark' })); localStorage.setItem('kr.lang', 'en'); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); });
      const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
      await p.goto(`http://127.0.0.1:${port}/#/`); await p.waitForTimeout(800);
      await p.evaluate(([port, ar]) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: `http://127.0.0.1:${port}/v/${ar}.webm`, name: `Clip ${ar}.webm`, subs: [`http://127.0.0.1:${port}/sub.srt`] } })), [port, ar]);
      await p.waitForSelector('.kt-player video', { timeout: 15000 }).catch(() => undefined);
      await p.waitForFunction(() => !!document.querySelector('.kt-subs .kt-cue'), null, { timeout: 10000 }).catch(() => undefined);
      const L = `web ${vp[0]}×${vp[1]} ${ar}:`;
      for (const ui of ['shown', 'hidden']) {
        await p.evaluate((ui) => document.querySelector('.kt-player')?.classList.toggle('hide-ui', ui === 'hidden'), ui); await p.waitForTimeout(450);
        const g = await p.evaluate(() => {
          const v = document.querySelector('.kt-player video'); const c = document.querySelector('.kt-subs:not(.top) .kt-cue'); if (!v || !c) return null;
          const r = v.getBoundingClientRect(); const vw = v.videoWidth, vh = v.videoHeight; let w = r.width, h = r.height; if (vw && vh) { if (r.width / r.height > vw / vh) w = r.height * vw / vh; else h = r.width * vh / vw; }
          const pic = { top: r.top + (r.height - h) / 2, bottom: r.top + (r.height + h) / 2, left: r.left + (r.width - w) / 2, right: r.left + (r.width + w) / 2 }; const cb = c.getBoundingClientRect();
          return { pic, cue: { top: cb.top, bottom: cb.bottom, left: cb.left, right: cb.right }, vw, vh };
        });
        if (!g) { ok(`${L} controls ${ui}: a cue drawn over a playing video`, false, g); continue; }
        const inside = g.cue.top >= g.pic.top - 2 && g.cue.bottom <= g.pic.bottom + 2 && g.cue.left >= g.pic.left - 2 && g.cue.right <= g.pic.right + 2;
        // (A picture too short for two lines may put the text right under it, never further than 8 px.)
        const shortPic = g.pic.bottom - g.pic.top < 90; const under = shortPic && g.cue.top >= g.pic.top - 2 && g.cue.top <= g.pic.bottom + 8;
        ok(`${L} controls ${ui}: the cue inside the picture (±2 px)${shortPic ? ' or right under a short one' : ''}`, inside || under, g);
        if (SHOTS && ui === 'shown') { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `subplace-web-${vp[0]}x${vp[1]}-${ar}.png`) }); }
      }
      ok(`${L} no page errors`, !errs.length, errs); await ctx.close();
    }
    await br.close(); web.close();
  }
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
