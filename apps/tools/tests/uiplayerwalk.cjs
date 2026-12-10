// UIHUNT2: the player's surfaces walked with the hunt kinds (tests/uiaudit.cjs — the audit function of tests/sizewalk.cjs):
// the bare player, its top bar's sheets (Subtitles with its Style, sound, More), the tools grid and every tool it opens
// (speed, chapters, decoder, zoom, capture, the two floating strips — frames and A-B —, …), every row of More (video,
// sound, bookmarks, jump, cut, Save frame …), the layout sheet. Each sheet is read top to bottom (scrolled a screen at a
// time). A stubbed phone (the in-app mpv) and a computer.
//   node tests/uiplayerwalk.cjs [p320,p360,p412,land,pc] [en|ar] [--theme dark|light] [--long] [--full <file>] [--shots <dir>]
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process');
const A = require('./uiaudit.cjs');
const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SIZES = { p320: { w: 320, h: 720 }, p360: { w: 360, h: 800 }, p412: { w: 412, h: 915 }, land: { w: 780, h: 360 }, pc: { w: 1280, h: 800, pc: true } };
const PL = (argv.find((a) => a.split(',').every((x) => SIZES[x])) || 'p412,pc').split(',');
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const THEMES = flag('--theme') ? [flag('--theme')] : ['dark'];
const LONG = argv.includes('--long'); const PART = flag('--part') || '';   // (--part top | tools | more: one third of the surfaces, for the release chain's time per test)
const on = (k) => !PART || PART === k; const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1700000).unref();
// (Tools that change a state and open nothing to audit — or leave the page: skipped by the grid pass.)
const SKIP = new Set(['lock', 'pip', 'rotation', 'aspect', 'repeat', 'shuffle', 'flipH', 'flipV', 'skip', 'background', 'ambient', 'chapter', 'subs', 'audio']);

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-uiplayer-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5', '-t', '30', '-c:v', 'libvpx', '-b:v', '60k', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped'); return; }
  const web = http.createServer((req, res) => { let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p === '/') p = '/index.html'; const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': A.mime(f) }); fs.createReadStream(f).pipe(res); }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const found = new Map(); let surfaces = 0;
  for (const pl of PL) for (const theme of THEMES) for (const lang of LANGS) {
    const S = SIZES[pl]; const pc = !!S.pc; const rtl = lang === 'ar';
    const ctx = await br.newContext(pc ? { viewport: { width: S.w, height: S.h }, colorScheme: theme } : { viewport: { width: S.w, height: S.h }, colorScheme: theme, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await A.stubShell(ctx, { pc, lang, base: BASE, theme }); if (LONG) await A.longStrings(ctx, lang);
    const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(`${BASE}/#/`); await p.waitForSelector('.view', { timeout: 15000 }); await sleep(800);
    let opened = false; for (let i = 0; i < 5 && !opened; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Lantern Grove 01', path: '/videos/Lantern Grove 01.webm' } })), `${BASE}/media/clip.webm`); opened = await p.waitForSelector('.kt-player', { timeout: 3000 }).then(() => true, () => false); }
    if (!opened) { console.log(`ERR ${pl} ${lang}: the player did not open`); await ctx.close(); continue; }
    await sleep(pc ? 1500 : 800); if (!pc) await p.evaluate(() => { const e = window.__emit; e('mpv', { prop: 'duration', value: 30 }); e('mpv', { event: 'loaded' }); e('mpv', { prop: 'chapter-list', value: JSON.stringify([{ title: 'Opening', time: 0 }, { title: 'Part A', time: 10 }]) }); });
    const record = (view, f) => { const key = `${pl} ${lang} ${theme} ${view} | ${f.ctl} | ${f.kind}`; if (!found.has(key)) found.set(key, { pl, lang, theme, view, ...f }); };
    const show = () => p.evaluate(() => { const r = document.querySelector('.kt-player'); r?.classList.remove('hide-ui'); r?.dispatchEvent(new PointerEvent('pointermove', { bubbles: true })); });
    const clean = async () => { await p.evaluate(() => { document.querySelectorAll('.sheet').forEach((s) => s.__close ? s.__close() : s.remove()); document.querySelectorAll('.sheet-scrim').forEach((s) => s.remove()); document.querySelectorAll('.kt-cap-panel .cap-head button').forEach((b) => b.click()); /* (Capture's side panel on a computer is no sheet: left open it covers every later sheet) */ }); await sleep(200); };
    const top = () => p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); return s ? s.getAttribute('aria-label') : null; });
    /** One surface: audited a screen at a time down its scroller (scope: the top sheet, or a selector). */
    const audit = async (view, scope) => {
      surfaces++; const steps = await p.evaluate(() => { const b = [...document.querySelectorAll('.sheet')].pop()?.querySelector('.sheet-body'); return b ? Math.min(6, Math.ceil(b.scrollHeight / Math.max(1, b.clientHeight))) : 1; });
      for (let k = 0; k < steps; k++) {
        if (k) { await p.evaluate((k) => { const b = [...document.querySelectorAll('.sheet')].pop()?.querySelector('.sheet-body'); if (b) b.scrollTop = k * b.clientHeight * 0.9; }, k); await sleep(250); }
        for (const f of await A.run(p, { pc, rtl, scope })) record(view + (k ? `@${k}` : ''), f);
        for (const f of await A.sliders(p, { scope: scope || '.sheet', drag: true })) record(view, f);
        if (SHOTS && k === 0) await p.screenshot({ path: path.join(SHOTS, `pw-${view.replace(/[^\w-]+/g, '_')}-${pl}-${lang}-${theme}${LONG ? '-long' : ''}.png`) });
      }
    };
    if (on('top')) await show(), await audit('player', '');
    // the top bar
    if (on('top')) for (const ic of ['subtitles', 'music', 'list', 'more']) { await clean(); await show(); const ok = await p.evaluate((ic) => { const b = document.querySelector(`.kt-top [data-icon="${ic}"]`); if (!b) return false; b.click(); return true; }, ic); if (!ok) continue; await sleep(900); if (await top()) await audit(`player>${ic}`); }
    // (A computer: the subtitle panel and its appearance bar — pc/subPanel.ts, pc/subStyleBar.ts.)
    if (on('top') && pc) { await clean(); if (await p.$('.pcx-pop')) { await p.keyboard.press('Escape'); await sleep(200); } await show(); await p.evaluate(() => document.querySelector('[data-ctl="subs-menu"]')?.click()); await sleep(900);
      if (await p.$('.pcx-subpanel')) { await audit('player>subtitle panel', '.pcx-subpanel'); await p.evaluate(() => document.querySelector('.pcx-sp-tools .pcx-pop-close')?.click()); await sleep(600); if (await p.$('.pcx-sb')) await audit('player>subtitle appearance', '.pcx-sb-wrap'); await p.keyboard.press('Escape'); await sleep(200); } }
    // the Subtitles sheet's own sheets (Find, the voice, the phone's files, a font list)
    if (on('top')) for (const sel of ['.kt-subtab[data-tab="type"]', '.kt-subtab[data-tab="colours"]', '.kt-subtab[data-tab="misc"]', '.kt-subtab[data-tab="delay"]', '.kt-subtab[data-tab="looks"]', '[data-act="find"]', '[data-act="pack"]', '.kt-auto-get']) { await clean(); await show(); await p.evaluate(() => document.querySelector('.kt-top [data-icon="subtitles"]')?.click()); await sleep(900); const ok = await p.evaluate((s) => { const b = document.querySelector(`.sheet ${s}`); if (!b) return false; b.click(); return true; }, sel); if (ok) { await sleep(900); if (await top()) await audit(`player>subtitles>${sel.replace(/[^\w-]+/g, '')}`); } }
    // the tools grid and each tool it opens
    await clean(); await show(); const tools = await p.evaluate(() => { document.querySelector('.kt-player [data-icon="grid"]')?.click(); return new Promise((r) => setTimeout(() => r([...document.querySelectorAll('.sheet [data-tool]')].map((b) => b.dataset.tool)), 700)); });
    if (tools.length && on('tools')) await audit('player>tools');
    if (on('tools')) for (const id of tools) {
      if (SKIP.has(id)) continue; await clean(); await show();
      await p.evaluate(() => document.querySelector('.kt-player [data-icon="grid"]')?.click()); await sleep(600); await p.evaluate((id) => document.querySelector(`.sheet [data-tool="${id}"]`)?.click(), id); await sleep(1000);
      const strip = await p.evaluate(() => [...document.querySelectorAll('.kt-fstrip')].filter((s) => s.getBoundingClientRect().width > 0).map((s) => s.dataset.strip));
      if (await top()) await audit(`player>tool-${id}`);
      for (const k of strip) await audit(`player>strip-${k}`, `.kt-fstrip[data-strip="${k}"]`);
      if (id === 'frames' || id === 'ab') { await clean(); await show(); await p.evaluate(() => document.querySelector('.kt-player [data-icon="grid"]')?.click()); await sleep(500); await p.evaluate((id) => document.querySelector(`.sheet [data-tool="${id}"]`)?.click(), id); await sleep(500); }
    }
    // every row of More
    await clean(); await show(); const rows = await p.evaluate(() => { document.querySelector('.kt-top [data-icon="more"]')?.click(); return new Promise((r) => setTimeout(() => r(document.querySelectorAll('.sheet .dest-row').length), 700)); });
    if (on('more')) for (let i = 0; i < rows; i++) {
      await clean(); await show(); await p.evaluate(() => document.querySelector('.kt-top [data-icon="more"]')?.click()); await sleep(600);
      const label = await p.evaluate((i) => { const b = document.querySelectorAll('.sheet .dest-row')[i]; if (!b) return ''; const l = b.querySelector('.grow')?.textContent?.trim() || ''; b.click(); return l; }, i); await sleep(1000);
      const name = await top(); if (name && label) await audit(`player>more>${label.slice(0, 24)}`);
    }
    // the layout sheet
    await clean(); await show(); await p.evaluate(() => document.querySelector('.kt-player [data-icon="grid"]')?.click()); await sleep(600); await p.evaluate(() => [...document.querySelectorAll('.sheet .row-actions .btn')].pop()?.click()); await sleep(800); if (on('tools') && await top()) await audit('player>tools>layout');
    if (errs.length) console.log(`page errors ${pl} ${lang} ${theme}: ${[...new Set(errs)].slice(0, 3).join(' || ')}`);
    await ctx.close();
  }
  await br.close(); web.close();
  const rows2 = [...found.values()]; const sum = {}; for (const r of rows2) sum[r.kind] = (sum[r.kind] || 0) + 1;
  const groups = new Map(); for (const r of rows2) { const k = `${r.kind} | ${r.ctl.replace(/ «.*$/, '')}`; const g = groups.get(k) || { n: 0, ex: r, views: new Set(), pls: new Set() }; g.n++; g.views.add(r.view); g.pls.add(`${r.pl}/${r.lang}`); groups.set(k, g); }
  for (const [k, g] of [...groups].sort((a, b) => b[1].n - a[1].n)) console.log(`FINDING ${k} | x${g.n} in ${[...g.views].slice(0, 3).join(', ')} [${[...g.pls].slice(0, 4).join(' ')}] | ${g.ex.ctl.slice(0, 60)} ${g.ex.info}`);
  if (flag('--full')) fs.writeFileSync(flag('--full'), rows2.map((r) => `${r.pl} ${r.lang} [${r.theme}] ${r.view} | ${r.ctl} | ${r.kind} | ${r.info}`).join('\n'));
  console.log(`${surfaces} player surfaces audited; ${rows2.length} findings ${JSON.stringify(sum)}`);
  process.exit(rows2.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
