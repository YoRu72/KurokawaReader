// node tests/svp.cjs [--shots <dir>] — SVP motion smoothing on a computer's mpv (svpRule.ts, svpRows.ts, mpv.ts; the
// shell's svp.rs through a fake bridge — SVP itself is never needed):
//   · the rule: off, on without a script, each scope (all, anime only, films and series) for an anime and a film; the
//     options — vf=@kt-svp:vapoursynth=[the script, forward slashes], hwdec=auto-copy — and hr-seek-framedrop=no;
//   · a file opened with SVP on: those options reach the shell's open over the decoding ones (pcOpen → mpvVideo); the
//     log line «Creating filter 'vapoursynth' failed» takes the filter off (vf remove @kt-svp) once and says so;
//   · Settings → Player → Video & decoder (en, ar): «SVP frame interpolation» with the engine's state — not installed
//     (Get SVP), ready (Open SVP), needs repair (How to fix) —; «Enable SVP» a switch, held off until SVP is ready;
//     turned on: the script asked for at the chosen rate and kept; scope and rate as segmented choices; nothing
//     yellow, amber or orange; Arabic right to left.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esb = require('esbuild');
const DIST = path.join(__dirname, '..', 'dist'); const SRC = path.join(__dirname, '..', 'src');
const SHOTS = (() => { const i = process.argv.indexOf('--shots'); return i >= 0 ? process.argv[i + 1] : undefined; })();
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 300000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)/.exec(c); if (!m || m[4] === '0') return false; const [r, g, b] = [m[1], m[2], m[3]].map(Number); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx - mn < 60) return false;
  const hh = mx === r ? ((g - b) / (mx - mn)) * 60 : mx === g ? (2 + (b - r) / (mx - mn)) * 60 : (4 + (r - g) / (mx - mn)) * 60; const hue = (hh + 360) % 360; return hue >= 20 && hue <= 65; };
const load = async (contents) => { const out = await esb.build({ stdin: { contents, resolveDir: path.join(SRC, 'player'), loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent', loader: { '.ttf': 'empty', '.woff2': 'empty', '.css': 'text' } }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

(async () => {
  // ---- the rule, and a file opened with it (node: mpv.ts over a fake shell)
  const ls = new Map(); global.localStorage = { getItem: (k) => (ls.has(k) ? ls.get(k) : null), setItem: (k, v) => ls.set(k, String(v)), removeItem: (k) => ls.delete(k) };
  global.window = global; global.document = { createElement: () => Object.assign(new EventTarget(), { className: '', style: {}, removeAttribute() {} }), documentElement: { classList: { add() {}, remove() {} } } };
  const opens = []; const cmds = []; let cb = null; const said = [];
  global.CustomEvent = class extends Event { constructor(t, o) { super(t); this.detail = o?.detail; } };
  const bus = new EventTarget(); global.addEventListener = bus.addEventListener.bind(bus); global.removeEventListener = bus.removeEventListener.bind(bus); global.dispatchEvent = bus.dispatchEvent.bind(bus);
  window.addEventListener('kt-svp-failed', () => said.push('failed'));
  global.kurokawaTools = { os: 'windows', mpvAvailable: async () => ({ available: true }), mpvOpen: async (o) => { opens.push(o); }, mpvCommand: async (o) => { cmds.push(o.args); }, mpvSet: async () => undefined, mpvGet: async () => ({ value: null }), mpvClose: async () => undefined, onMpv: (c) => { cb = c; return () => { cb = null; }; }, mpvTimeRate: async () => undefined };
  const M = await load("export * from './svpRule'; export { pcOpen } from './engine'; export { mpvVideo } from './mpv'; export { DEFAULT_PREFS } from './prefs';");
  const P = { ...M.DEFAULT_PREFS, svp: true, svpVpy: 'C:\\Users\\u\\AppData\\Roaming\\kt\\svp\\svp.vpy', svpScope: 'all' };
  ok('rule: off by default, and on without a script nothing', !M.svpFor(M.DEFAULT_PREFS, false) && !M.svpFor({ ...P, svpVpy: '' }, false));
  const r = M.svpFor(P, false);
  ok('rule: the filter on the script (forward slashes), the decoder copying back, exact seeks keeping frames', r.options.vf === '@kt-svp:vapoursynth=[C:/Users/u/AppData/Roaming/kt/svp/svp.vpy]' && r.options.hwdec === 'auto-copy' && r.lines.includes('hr-seek-framedrop=no'), r);
  ok('rule: anime only → an anime yes, a film no; films and series → the other way round', !!M.svpFor({ ...P, svpScope: 'anime' }, true) && !M.svpFor({ ...P, svpScope: 'anime' }, false) && !!M.svpFor({ ...P, svpScope: 'non-anime' }, false) && !M.svpFor({ ...P, svpScope: 'non-anime' }, true));
  ok('rule: the failure line told from others', M.svpFailed("vf: Creating filter 'vapoursynth' failed.", 'error') && M.svpFailed('vapoursynth: Script evaluation failed', 'error') && !M.svpFailed('vapoursynth: loaded', 'v') && !M.svpFailed('cplayer: vapoursynth mentioned', 'error'));
  const pc = M.pcOpen({ ...P, hwdec: 'hw', yuv420p: true }, false);
  ok('pcOpen: SVP on → its options and its line', pc.svp === true && pc.svpOptions.vf.startsWith('@kt-svp:') && pc.lines.includes('hr-seek-framedrop=no'), pc);
  M.mpvVideo('C:/v/a.mkv', { extra: { hwdec: 'd3d11va', vf: 'format=yuv420p' }, pc });
  await sleep(200);
  ok('open: the filter and the decoder SVP needs win over the decoding ones; the line goes with the reader\'s', opens.length === 1 && opens[0].options.vf === r.options.vf && opens[0].options.hwdec === 'auto-copy' && /hr-seek-framedrop=no/.test(opens[0].extra ?? ''), opens[0] && { options: opens[0].options, extra: opens[0].extra });
  cb({ log: "vf: Creating filter 'vapoursynth' failed.", level: 'error' }); await sleep(150); cb({ log: "vf: Creating filter 'vapoursynth' failed.", level: 'error' }); await sleep(150);
  ok('the filter failing: taken off once (vf remove @kt-svp), the reader told once', JSON.stringify(cmds.filter((c) => c[0] === 'vf')) === JSON.stringify([['vf', 'remove', '@kt-svp']]) && said.length === 1, { cmds, said });
  const pc0 = M.pcOpen({ ...M.DEFAULT_PREFS }, false); ok('pcOpen: SVP off → nothing of it', !pc0.svp && !pc0.svpOptions && !pc0.lines.includes('hr-seek-framedrop=no'));
  cb = null; delete global.kurokawaTools;

  // ---- Settings
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2' }[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
  }).listen(0); const base = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch();
  const READY = { supported: true, reason: null, installed: true, ready: true, loadable: true, loadError: null, linux: false };
  for (const lang of ['en', 'ar']) for (const [mode, st] of [['none', { ...READY, installed: false, ready: false, loadable: null }], ['repair', { ...READY, loadable: false, loadError: 'VSScript.dll failed to load (0x7e)' }], ['ready', READY]]) {
    const T = `${lang} ${mode}:`;
    const ctx = await br.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'dark' });
    await ctx.route('**/*', (q) => (q.request().url().startsWith(base) ? q.continue() : q.fulfill({ status: 404, body: '' })));
    await ctx.addInitScript(([lang, st]) => {
      if (location.protocol !== 'http:') return;
      if (!localStorage.getItem('seeded')) { localStorage.setItem('seeded', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: 'dark', pcEngine: 'mpv' })); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.firstrun', '1'); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); }
      const any = (o) => new Proxy(o, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      window.__svp = { applies: [], launched: 0 };
      window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'windows', list: async () => [], onTasks: (c) => { c([]); return () => {}; }, on: () => () => {}, defaultDir: async () => '/d',
        mpvAvailable: async () => ({ available: true, path: 'C:/kt/libmpv-2.dll' }), svpStatus: async () => st, svpLaunch: async () => { window.__svp.launched++; return true; },
        svpApply: async (o) => { window.__svp.applies.push(o.target); return `C:\\Users\\u\\AppData\\Roaming\\kt\\svp\\svp.vpy`; } });
    }, [lang, st]);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${base}/#/`); await sleep(800);
    await p.goto(`${base}/#/settings/player/decoding`); await p.waitForSelector('#player .kt-svp-rows .kt-svp-engine', { timeout: 15000 }).catch(() => undefined); await sleep(600);
    const read = () => p.evaluate(() => { const box = document.querySelector('#player .kt-svp-rows'); if (!box) return null; const sw = box.querySelector('[data-svp="enable"] input');
      return { title: box.querySelector('h4')?.textContent, state: box.querySelector('.kt-svp-engine')?.dataset.state, pill: box.querySelector('.kt-svp-pill')?.textContent, acts: [...box.querySelectorAll('.kt-svp-acts button')].map((b) => b.dataset.act),
        sw: sw ? { role: sw.getAttribute('role'), on: sw.checked, disabled: sw.disabled } : null, segs: [...box.querySelectorAll('.kt-svp-segs')].map((s) => [...s.querySelectorAll('button')].map((b) => [b.textContent, b.getAttribute('aria-checked'), b.disabled])),
        rtl: getComputedStyle(box).direction === 'rtl', warm: [box, ...box.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]), checks: [...box.querySelectorAll('input[type=checkbox]')].filter((i) => i.getAttribute('role') !== 'switch').length }; });
    let r0 = await read();
    ok(`${T} «SVP frame interpolation» under Video & decoder, its engine row`, !!r0 && !!r0.title && !!r0.pill, r0);
    ok(`${T} every on/off a switch; nothing yellow, amber or orange; ${lang === 'ar' ? 'right to left' : 'left to right'}`, !!r0 && r0.sw?.role === 'switch' && !r0.checks && !r0.warm.filter(warm).length && r0.rtl === (lang === 'ar'), r0 && { ...r0, warm: r0.warm.filter(warm) });
    if (mode === 'none') ok(`${T} not installed: Get SVP, «Enable SVP» held off`, r0.state === 'neutral' && r0.acts.includes('get') && !r0.acts.includes('open') && r0.sw.disabled, r0);
    if (mode === 'repair') { ok(`${T} needs repair: How to fix and Open SVP, «Enable SVP» held off`, r0.state === 'bad' && r0.acts.includes('fix') && r0.acts.includes('open') && r0.sw.disabled, r0);
      await p.click('#player .kt-svp-rows [data-act="fix"]'); await sleep(200); ok(`${T} How to fix: the reason and the remedy shown`, await p.evaluate(() => /0x7e/.test(document.querySelector('#player .kt-svp-fix')?.textContent ?? ''))); }
    if (mode === 'ready') {
      ok(`${T} ready: Open SVP, «Enable SVP» possible, scope and rate held until it is on (All content, Double)`, r0.state === 'ok' && r0.acts.includes('open') && !r0.sw.disabled && !r0.sw.on && r0.segs.length === 2 && r0.segs[0][0][1] === 'true' && r0.segs[1][0][1] === 'true' && r0.segs.flat().every((x) => x[2]), r0);
      await p.click('#player .kt-svp-rows [data-act="open"]'); await sleep(200); ok(`${T} Open SVP starts SVP Manager`, (await p.evaluate(() => window.__svp.launched)) === 1);
      await p.evaluate(() => document.querySelector('#player .kt-svp-rows [data-svp="enable"] input').click()); await sleep(500);
      const kept = await p.evaluate(() => ({ applies: window.__svp.applies, prefs: JSON.parse(localStorage.getItem('kt.player') ?? '{}') }));
      const r1 = await read();
      ok(`${T} turned on: the script asked for at «double» and kept with SVP on; the choices open`, kept.applies.join() === 'double' && kept.prefs.svp === true && /svp\.vpy$/.test(kept.prefs.svpVpy) && r1.sw.on && r1.segs.flat().every((x) => !x[2]), { kept, r1 });
      await p.evaluate(() => document.querySelectorAll('#player .kt-svp-rows [data-svp="rate"] button')[2].click()); await sleep(400);
      await p.evaluate(() => document.querySelectorAll('#player .kt-svp-rows [data-svp="scope"] button')[1].click()); await sleep(300);
      const k2 = await p.evaluate(() => ({ applies: window.__svp.applies, prefs: JSON.parse(localStorage.getItem('kt.player') ?? '{}') }));
      ok(`${T} 60 fps: the script written again for 60; Anime only kept`, k2.applies.join() === 'double,60' && k2.prefs.svpTarget === '60' && k2.prefs.svpScope === 'anime', k2);
      if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.evaluate(() => document.querySelector('#player .kt-svp-rows').scrollIntoView({ block: 'center' })); await sleep(300); await (await p.$('#player .kt-svp-rows')).screenshot({ path: path.join(SHOTS, `svp-row-${lang}.png`) }); }
    } else if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.evaluate(() => document.querySelector('#player .kt-svp-rows').scrollIntoView({ block: 'center' })); await sleep(300); await (await p.$('#player .kt-svp-rows')).screenshot({ path: path.join(SHOTS, `svp-row-${mode}-${lang}.png`) }); }
    ok(`${T} no page errors`, !errs.length, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
