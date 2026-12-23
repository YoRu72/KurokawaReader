// node tests/cardscale.cjs [en|ar] : the card system (src/styles/cards.css, src/ui/cards.ts), with fakes only — the
// catalogue and the pictures answered here, nothing else reached.
//   · ONE base size (--card-base) drives the cards: poster = base, square = base, landscape = base x 1.9, wide = base x 2.2,
//     and each shape keeps its aspect (2:3, 1:1, 16:9, 16:9); the phone and the computer have different bases;
//   · three widths on the phone (360, 412, 600) and three on the computer (1024, 1280, 1920): the base follows the width
//     inside its floor and ceiling, and every card on the TV Discover page follows it;
//   · skeletons are the real geometry: when a row's cards come, the first card's box and the row's box are the same as
//     the placeholder's (poster, landscape tile, wide card), so nothing under it moves; no native spinner in a skeleton;
//   · the grids (TV browse results) take their columns from the same base;
//   · shots (phone 360 / 412, computer 1280, English and Arabic) into KT_SHOTS_DIR (prefix KT_SHOT_PREFIX).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS_DIR || path.join(os.tmpdir(), 'kt-cardscale-shots'); const PRE = process.env.KT_SHOT_PREFIX || '';
fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = process.argv[2] === 'en' || process.argv[2] === 'ar' ? [process.argv[2]] : ['en', 'ar'];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
const SVG = (c) => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="60"><rect width="40" height="60" fill="${c}"/></svg>`;
const TV = (i, type) => ({ id: `tt20000${i}`, imdb_id: `tt20000${i}`, type, name: `${type === 'movie' ? 'Film' : 'Series'} ${i}`, poster: `https://img.example/p${i}.svg`, background: `https://img.example/b${i}.svg`, releaseInfo: '2024', imdbRating: '8.1', genres: ['Drama'] });
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 300))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 600000).unref();
const near = (a, b, e = 0.75) => Math.abs(a - b) <= e;

// What the page measures about itself: the base as pixels (a probe element takes the variable), and the first card of a kind.
const MEASURE = `(() => {
  const probe = document.createElement('i'); probe.style.cssText = 'position:fixed;visibility:hidden;width:var(--card-base);height:0'; document.body.append(probe);
  const base = probe.getBoundingClientRect().width; probe.remove();
  const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { w: r.width, h: r.height }; };
  // (The home rows are landscape now: a poster is measured as the Browse grid and the search draw it, put into a row.)
  const row = document.querySelector('.kc-row') ?? document.body; const pe = document.createElement('div'); pe.className = 'dc-poster kc kc-poster kc-text'; pe.innerHTML = '<span class="kc-pic"></span><span class="kc-title">x</span><span class="kc-sub">y</span>'; row.append(pe);
  const pb = pe.getBoundingClientRect(), ppb = pe.firstChild.getBoundingClientRect(); pe.remove();
  return { base, pc: document.documentElement.classList.contains('pc'), poster: { w: pb.width, h: pb.height }, posterPic: { w: ppb.width, h: ppb.height }, land: box('.dc-land'), landPic: box('.dc-land .kc-pic'), tile: box('.dc-tile:not(.square)'), cont: box('.dc-cont'), vw: innerWidth };
})()`;
// The phone's base: clamp(120px, 32vw, 152px); the computer's: clamp(160px, 13.5vw, 208px).
// (A computer's window over 1440 px wide — the interface grown with it, src/styles/pcwide.css — keeps its cards about 200 px
// on screen whatever the automatic zoom: max(168 px, 200 px / zoom) in CSS px, 200 on screen up to zoom 1.19.)
const expectBase = (pc, vw) => (pc ? (vw > 1440 ? 200 : Math.min(208, Math.max(160, 0.135 * vw))) : Math.min(152, Math.max(120, 0.32 * vw)));

async function open(br, lang, vw, vh, pc, hold) {
  const ctx = await br.newContext(pc ? { viewport: { width: vw, height: vh } } : { viewport: { width: vw, height: vh }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage(); p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.errs = errs;
  await p.route('**/*', (r) => { const u = r.request().url(); if (u.startsWith('http://127.0.0.1:')) return r.continue(); return r.fulfill({ status: 404, headers: cors, body: '' }); });
  await p.route('https://img.example/**', (r) => r.fulfill({ headers: cors, contentType: 'image/svg+xml', body: SVG('#3a5a8c') }));
  p.gate = { open: !hold }; p.waiting = [];
  const answer = (r) => { const type = r.request().url().includes('/movie/') ? 'movie' : 'series'; r.fulfill({ headers: cors, json: { metas: Array.from({ length: 14 }, (_, i) => TV(i, type)) } }); };
  await p.route('https://cinemeta-catalogs.strem.io/**', (r) => { if (p.gate.open) answer(r); else p.waiting.push(() => answer(r)); });
  await p.route('https://v3-cinemeta.strem.io/**', (r) => r.fulfill({ headers: cors, json: { meta: TV(1, 'series') } }));
  p.release = () => { p.gate.open = true; for (const f of p.waiting.splice(0)) f(); };
  // (Every row's skeleton, measured the moment before its cards replace it: its first card and the row's own box.)
  await p.addInitScript(({ l }) => {
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv'], lang: l })); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.tv.tab', 'discover');
    localStorage.setItem('kt.update.lastCheck', String(Date.now()));
    localStorage.setItem('kt.player.memory', JSON.stringify({ 'half.mp4': { pos: 600, duration: 6000, at: Date.now(), imdbId: 'tt200003', show: 'Film 3', cover: 'https://img.example/b3.svg' } }));
    localStorage.setItem('kt.tv.seen', JSON.stringify({ tt200001: Date.now() }));
    window.__swaps = []; const orig = Element.prototype.replaceChildren; const done = new WeakSet();
    Element.prototype.replaceChildren = function (...a) {
      if (this.classList && this.classList.contains('kc-row') && !done.has(this)) {
        const m = () => { const c = this.firstElementChild; const rr = this.getBoundingClientRect(); const cr = c ? c.getBoundingClientRect() : null; return { w: cr ? cr.width : 0, h: cr ? cr.height : 0, rowH: rr.height, top: rr.top + scrollY, skel: !!c && c.classList.contains('kc-skel'), n: this.children.length, spin: !!this.querySelector('.spinner, progress') }; };
        const before = m(); const out = orig.apply(this, a); const after = m();
        if (before.skel && !after.skel) { done.add(this); window.__swaps.push({ kind: [...this.classList].find((c) => c.startsWith('dc-k-')), before, after }); }
        return out;
      }
      return orig.apply(this, a);
    };
  }, { l: lang });
  return { ctx, p };
}

(async () => {
  const web = serve(DIST).listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  for (const lang of LANGS) {
    // ---- the base and the shapes, at three widths on the phone and on the computer
    for (const [pc, widths] of [[false, [360, 412, 600]], [true, [1024, 1280, 1920]]]) {
      const bases = [];
      for (const vw of widths) {
        const tag = `${lang} ${pc ? 'pc' : 'phone'} ${vw}`; const { ctx, p } = await open(br, lang, vw, pc ? 900 : 860, pc, false);
        await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-poster', { timeout: 20000 }); await p.waitForSelector('.dc-cont', { timeout: 20000 }); await p.waitForTimeout(300);
        const m = await p.evaluate(MEASURE); bases.push(m.base);
        ok(`${tag}: ${pc ? 'the computer' : 'the phone'} layout`, m.pc === pc, m);
        ok(`${tag}: the base is ${expectBase(pc, m.vw).toFixed(1)} px (floor, width, ceiling)`, near(m.base, expectBase(pc, m.vw), 1), m.base);
        ok(`${tag}: a poster is the base wide, 2:3`, near(m.poster.w, m.base) && near(m.posterPic.h, m.base * 1.5, 1.2), m);
        ok(`${tag}: a home row's ${pc ? 'landscape card is base x 1.9, its picture 16:9' : 'cards are posters (no landscape card on a phone)'}`, !pc ? !m.land : near(m.land.w, m.base * 1.9, 1) && near(m.landPic.h, (m.base * 1.9 * 9) / 16, 1.2), m);
        ok(`${tag}: a landscape tile is base x 1.9, 16:9`, near(m.tile.w, m.base * 1.9, 1) && near(m.tile.h, (m.base * 1.9 * 9) / 16, 1.2), m);
        ok(`${tag}: a wide card is base x 2.2, 16:9`, near(m.cont.w, m.base * 2.2, 1) && near(m.cont.h, (m.base * 2.2 * 9) / 16, 1.2), m);
        // (The square, in a row: the same classes the studios' tiles carry.)
        const sq = await p.evaluate(() => { const row = document.querySelector('.kc-row'); const e = document.createElement('div'); e.className = 'dc-tile kc kc-pic square kc-square'; row.append(e); const r = e.getBoundingClientRect(); e.remove(); return { w: r.width, h: r.height }; });
        ok(`${tag}: a square is the base wide, 1:1`, near(sq.w, m.base) && near(sq.h, m.base), sq);
        // (A grid of results: its columns take the same base — the card is never narrower than the base, never twice it.)
        const g = await p.evaluate(() => { const gr = document.createElement('div'); gr.className = 'anime-grid kc-grid'; gr.style.width = Math.min(innerWidth - 32, 1200) + 'px'; gr.style.position = 'fixed'; gr.style.top = '0'; gr.style.visibility = 'hidden'; for (let i = 0; i < 24; i++) { const c = document.createElement('div'); c.className = 'anime-card kc kc-poster'; c.style.height = '10px'; gr.append(c); } document.body.append(gr); const w = [...gr.children].map((c) => c.getBoundingClientRect().width); const cols = getComputedStyle(gr).gridTemplateColumns.split(' ').length; gr.remove(); return { w: w[0], cols }; });
        ok(`${tag}: a grid's cards are between 1.05 x base and 2.1 x base wide (${g.cols} columns)`, g.w >= m.base * 1.05 - 1 && g.w < m.base * 2.1, g);
        ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
        if (vw === (pc ? 1280 : 412) || (!pc && vw === 360)) await p.screenshot({ path: path.join(SHOTS, `${PRE}cards-${pc ? 'pc' : 'phone'}${vw}-${lang}.png`) });
        await ctx.close();
      }
      ok(`${lang} ${pc ? 'pc' : 'phone'}: the base grows with the width (${bases.map((b) => b.toFixed(0)).join(' → ')})`, bases[0] <= bases[1] && bases[1] <= bases[2] && bases[0] < bases[2]);
    }
    // ---- the phone's base differs from the computer's at the same width
    {
      const a = await open(br, lang, 1024, 800, false, false); await a.p.goto(base); await a.p.waitForSelector('.nav, nav, .rail, body'); const b1 = await a.p.evaluate(MEASURE); await a.ctx.close();
      const b = await open(br, lang, 1024, 800, true, false); await b.p.goto(base); await b.p.waitForSelector('html.pc'); const b2 = await b.p.evaluate(MEASURE); await b.ctx.close();
      ok(`${lang}: the same 1024 px window has its own base on the phone (${b1.base.toFixed(1)}) and on the computer (${b2.base.toFixed(1)})`, b1.pc === false && b2.pc === true && b2.base > b1.base + 5, { b1, b2 });
    }
    // ---- skeletons are the real geometry (the catalogue held back; then answered)
    for (const [pc, vw, vh] of [[false, 412, 860], [true, 1280, 900]]) {
      const tag = `${lang} ${pc ? 'pc 1280' : 'phone 412'}`; const { ctx, p } = await open(br, lang, vw, vh, pc, true);
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-rail:not([hidden]) .kc-skel', { timeout: 20000 }); // (a rail hidden until it has a card — «New episodes», views/newEpisodes.ts — holds its skeleton out of sight: not a row shown)
      const skels = await p.evaluate(() => [...document.querySelectorAll('.dc-rail:not([hidden])')].filter((r) => r.querySelector('.kc-skel')).map((r) => { const c = r.querySelector('.kc-skel'); const b = c.getBoundingClientRect(); return { kind: r.querySelector('.kc-row').className.match(/dc-k-\w+/)[0], w: b.width, h: b.height, spin: !!r.querySelector('.spinner, progress, [role=progressbar]'), shimmer: getComputedStyle(c.classList.contains('kc-pic') ? c : c.querySelector('.kc-pic'), '::after').animationName }; }));
      ok(`${tag}: the held rows show skeletons (${skels.length} rows), none with a spinner or progress element`, skels.length >= 6 && skels.every((s) => !s.spin), skels);
      ok(`${tag}: skeletons shimmer (no spinner), and are hidden from a screen reader`, skels.every((s) => /shimmer/.test(s.shimmer)) && (await p.$$eval('.kc-skel', (xs) => xs.every((x) => x.getAttribute('aria-hidden') === 'true'))));
      await p.evaluate(() => document.querySelectorAll('.dc-rail')[2].scrollIntoView({ block: 'start' })); await p.waitForTimeout(250);
      await p.screenshot({ path: path.join(SHOTS, `${PRE}skeleton-${pc ? 'pc1280' : 'phone412'}-${lang}.png`) });
      const KR = pc ? 'dc-k-land' : 'dc-k-poster'; p.release(); await p.waitForSelector(pc ? '.dc-land' : '.dc-poster', { timeout: 20000 }); await p.waitForTimeout(400);
      const sw = await p.evaluate(() => window.__swaps);
      const by = (k) => sw.filter((s) => s.kind === k);
      for (const k of [KR, 'dc-k-tile', 'dc-k-cont']) {
        const s = by(k)[0];
        ok(`${tag}: the ${k.slice(5)} row — the first card and the row are the placeholder's size when the cards come`, !!s && s.before.skel && s.before.w > 0 && near(s.before.w, s.after.w, 0.6) && near(s.before.h, s.after.h, 0.6) && near(s.before.rowH, s.after.rowH, 0.6) && near(s.before.top, s.after.top, 0.6), s);
      }
      ok(`${tag}: every ${KR.slice(5)} row of the page kept its height (${by(KR).length} rows)`, by(KR).length >= 6 && by(KR).every((s) => near(s.before.rowH, s.after.rowH, 0.6) && near(s.before.h, s.after.h, 0.6)), by(KR).map((s) => [s.before.rowH, s.after.rowH]));
      ok(`${tag}: the page raised no error`, p.errs.length === 0, p.errs);
      await ctx.close();
    }
    // ---- a row of each shape, for the eye (the shots): poster, landscape, square, wide
    for (const [pc, vw, vh, name] of [[false, 360, 800, 'phone360'], [false, 412, 860, 'phone412'], [true, 1280, 900, 'pc1280']]) {
      const { ctx, p } = await open(br, lang, vw, vh, pc, false);
      await p.goto(`${base}#/tv?tab=discover`); await p.waitForSelector('.dc-poster'); await p.waitForSelector('.dc-cont');
      await p.evaluate(() => { const row = document.querySelector('.dc-k-tile'); const e = document.createElement('div'); e.className = 'dc-tile kc kc-pic square kc-square'; e.style.background = 'var(--md-surface-container-high)'; row.append(e); });
      await p.evaluate(() => document.querySelector('.dc-k-tile').scrollIntoView({ block: 'center' })); await p.waitForTimeout(300);
      await p.screenshot({ path: path.join(SHOTS, `${PRE}shapes-${name}-${lang}.png`) });
      await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})();
