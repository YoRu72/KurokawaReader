// A computer's player layout edited over the video (src/player/pc/layoutEditor.ts, pcSlots.ts, pc/chrome.ts): opened
// from the tools grid's «Player layout»; the bars drawn as seven slots and Hidden, left to right in Arabic too; a
// button dragged from one slot to another (the volume to the top left, before the title) and kept by Done — the real
// bars follow; a shell (Centred) puts the transport in the middle; a layout saved by name, chosen again later; a
// button hidden from the selection's actions leaves the bars; Cancel, Escape and Back change nothing (saved layouts too); a
// 31st saved layout refused; every button of the
// editor at least 44 px. Made-up video (ffmpeg testsrc), no other site. Shots only with --shots <dir>.
const path = require('node:path'); const fs = require('node:fs'); const os = require('node:os'); const http = require('node:http'); const { execFileSync } = require('node:child_process');
const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const SHOTS = flag('--shots'); if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '')); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function end() { console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0); }

(async () => {
  let chromium; try { ({ chromium } = require('playwright')); } catch { console.log('skip (no playwright)'); end(); return; }
  const MEDIA = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-pclayout-'));
  try { execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=5', '-t', '60', '-c:v', 'libvpx', '-b:v', '80k', '-g', '5', path.join(MEDIA, 'clip.webm')]); }
  catch { console.log('ffmpeg not available — skipped'); end(); return; }
  const web = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
    const f = p.startsWith('/media/') ? path.join(MEDIA, p.slice(7)) : path.join(DIST, p);
    if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const type = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.webm': 'video/webm' }[path.extname(f)] || 'application/octet-stream';
    const size = fs.statSync(f).size; const range = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    if (range) { const a = Number(range[1]), b = range[2] ? Number(range[2]) : size - 1; res.writeHead(206, { 'content-type': type, 'content-range': `bytes ${a}-${b}/${size}`, 'accept-ranges': 'bytes', 'content-length': b - a + 1 }); fs.createReadStream(f, { start: a, end: b }).pipe(res); return; }
    res.writeHead(200, { 'content-type': type, 'content-length': size }); fs.createReadStream(f).pipe(res);
  }).listen(0);
  const BASE = `http://127.0.0.1:${web.address().port}`;
  const br = await chromium.launch(); const errors = [];
  const open = async (lang, width = 1258) => {
    const ctx = await br.newContext({ viewport: { width, height: 760 }, colorScheme: 'dark', deviceScaleFactor: SHOTS ? 2 : 1 }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(`${lang}: ${e.message}`));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript((l) => {
      localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, saveText: async (o) => { window.__saved = o; return { path: '/x/' + o.name }; } }, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 60 })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', playerPauseOverlay: false })); }
    }, lang);
    await p.goto(`${BASE}/#/`); await p.waitForTimeout(800);
    for (let i = 0; i < 5; i++) { await p.evaluate((u) => window.dispatchEvent(new CustomEvent('kt:play', { detail: { url: u, name: 'Made-up Show · S01E02', meta: { title: 'Made-up Show', season: 1, episode: 2 } } })), `${BASE}/media/clip.webm`); if (await p.waitForSelector('.kt-player.pcx video.kt-video', { timeout: 3000 }).then(() => true, () => false)) break; }
    await p.waitForTimeout(600);
    return { p, ctx };
  };
  const editor = async (p) => {
    // (The tools grid, then its «Player layout».)
    await p.evaluate(() => { document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player.pcx [data-part="tools-grid"]')?.click(); });
    await p.waitForSelector('.sheet .kt-tool-grid', { timeout: 5000 });
    await p.evaluate(() => [...document.querySelectorAll('.sheet .row-actions .btn')].pop()?.click());
    await p.waitForSelector('.kt-lyed', { timeout: 5000 }); await sleep(200);
  };
  const slotIds = (p, sel) => p.$$eval(`${sel} [data-drag-id]`, (els) => els.map((e) => e.dataset.dragId).join());
  const drag = async (p, from, toSel) => {
    const a = await p.$eval(`.kt-lyed [data-drag-id="${from}"]`, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const b = await p.$eval(toSel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + 4, y: r.y + r.height / 2 }; });
    await p.mouse.move(a.x, a.y); await p.mouse.down(); await p.mouse.move(a.x + 10, a.y + 10, { steps: 3 }); await p.mouse.move(b.x, b.y, { steps: 8 }); await p.mouse.up(); await sleep(120);
  };

  for (const lang of ['en', 'ar']) {
    const { p, ctx } = await open(lang);
    await editor(p);
    const z = await p.$$eval('.kt-lyed [data-drop-slot]', (els) => els.map((e) => e.dataset.dropSlot).join());
    ok(`${lang}: the editor over the video — seven slots and Hidden`, z === 'top-left,top-right,seek-leading,seek-trailing,bottom-left,bottom-center,bottom-right,hidden', z);
    const dir = await p.$eval('.kt-lyed-stage', (e) => getComputedStyle(e).direction); const tl = await p.$eval('[data-drop-slot="top-left"]', (e) => e.getBoundingClientRect().left); const tr = await p.$eval('[data-drop-slot="top-right"]', (e) => e.getBoundingClientRect().left);
    ok(`${lang}: the mock bars run left to right (as the bars do)`, dir === 'ltr' && tl < tr, { dir, tl, tr });
    const small = await p.$$eval('.kt-lyed button', (bs) => bs.filter((b) => b.offsetParent).map((b) => { const r = b.getBoundingClientRect(); return { t: b.textContent || b.getAttribute('aria-label'), w: r.width, h: r.height }; }).filter((r) => r.h < 32 || r.w < 32));
    ok(`${lang}: no button of the editor too small to hit`, small.length === 0, small);
    const items = await p.$$eval('.kt-lyed-zone:not(.tray) .kt-lyed-item', (bs) => bs.map((b) => b.getBoundingClientRect()).filter((r) => r.width < 48 || r.height < 48).length);
    ok(`${lang}: every button in the slots at least 48 px`, items === 0, items);
    ok(`${lang}: the classic layout — lock, the transport and the volume bottom left`, (await slotIds(p, '[data-drop-slot="bottom-left"]')).endsWith('volume'));
    if (SHOTS && lang === 'en') await p.screenshot({ path: path.join(SHOTS, 'pc1258-en-1-editor.png') });
    // ---- a drag: the volume to the top left, before the title
    await drag(p, 'volume', '.kt-lyed [data-drop-slot="top-left"] [data-drag-id="title"]');
    ok(`${lang}: dragged — the volume now top left, before the title`, (await slotIds(p, '[data-drop-slot="top-left"]')) === 'back,volume,title' && !(await slotIds(p, '[data-drop-slot="bottom-left"]')).includes('volume'), await slotIds(p, '[data-drop-slot="top-left"]'));
    if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `pc1258-${lang}-2-dragged.png`) });
    await p.click('.kt-lyed [data-act="done"]'); await sleep(250);
    const real = await p.evaluate(() => ({ top: !!document.querySelector('.kt-player .pcx-top-l .pcx-vol'), bottom: !!document.querySelector('.kt-player .pcx-g-l .pcx-vol'), saved: JSON.parse(localStorage.getItem('kt.player')).pcSlots?.find((c) => c.id === 'volume')?.slot, gone: !document.querySelector('.kt-lyed') }));
    ok(`${lang}: Done — the real top bar has the volume, the bottom bar not; kept`, real.top && !real.bottom && real.saved === 'top-left' && real.gone, real);
    if (SHOTS && lang === 'en') { await p.evaluate(() => document.querySelector('.kt-player')?.classList.remove('hide-ui')); await p.screenshot({ path: path.join(SHOTS, 'pc1258-en-3-bars-after.png') }); }
    // ---- a shell, then saved by name; Cancel changes nothing
    await editor(p); await p.click('.kt-lyed [data-shell="centred"]');
    ok(`${lang}: Centred — the transport in the middle`, (await slotIds(p, '[data-drop-slot="bottom-center"]')) === 'prev,seek-back,play-pause,seek-forward,next');
    await p.fill('.kt-lyed-name-in', 'Film night'); await p.press('.kt-lyed-name-in', 'Enter'); await sleep(150);
    ok(`${lang}: saved as a layout of my own, chosen`, (await p.$$eval('.kt-lyed [data-profile]', (bs) => bs.map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`).join())) === 'Film night:true');
    await p.click('.kt-lyed [data-drag-id="lock"]'); await p.click('.kt-lyed-insp [data-to="hidden"]');
    ok(`${lang}: hidden from the selection's actions — in Hidden now`, (await slotIds(p, '[data-drop-slot="hidden"]')).split(',').includes('lock'));
    await p.click('.kt-lyed [data-act="done"]'); await sleep(250);
    const c = await p.evaluate(() => ({ play: !!document.querySelector('.kt-player .pcx-g-c .pcx-play'), lock: !!document.querySelector('.kt-player [data-part="lock"]')?.isConnected, P: JSON.parse(localStorage.getItem('kt.player')) }));
    ok(`${lang}: Done — play in the centre group, the lock gone; the saved layout updated too`, c.play && !c.lock && c.P.pcProfiles?.[0]?.name === 'Film night' && !c.P.pcProfiles[0].places.some((x) => x.id === 'lock' && !x.hidden) && c.P.pcProfile === c.P.pcProfiles[0].id, { play: c.play, prof: c.P.pcProfile });
    await editor(p); await p.click('.kt-lyed [data-shell="minimal"]'); await p.click('.kt-lyed [data-act="cancel"]'); await sleep(200);
    ok(`${lang}: Cancel — nothing changed`, await p.evaluate(() => !!document.querySelector('.kt-player .pcx-g-c .pcx-play') && !document.querySelector('.kt-lyed')));
    await editor(p); await p.click('.kt-lyed [data-shell="minimal"]'); await p.keyboard.press('Escape'); await sleep(200);
    ok(`${lang}: Escape — the editor shut, the player still open, nothing changed`, await p.evaluate(() => !document.querySelector('.kt-lyed') && !!document.querySelector('.kt-player .pcx-g-c .pcx-play')));
    // ---- Hidden offers each thing once; the saved layout renamed, written to a file and read back as a new one
    await editor(p);
    const hid = (await slotIds(p, '[data-drop-slot="hidden"]')).split(',').filter(Boolean); const shown = await slotIds(p, '.kt-lyed-stage');
    ok(`${lang}: Hidden — nothing twice, no tool doing a bar part's job (lock, sound, subtitles, episodes)`, new Set(hid).size === hid.length && !hid.some((id) => ['audio', 'subs', 'episodes'].includes(id)) && !hid.some((id) => shown.split(',').includes(id)), hid);
    await p.fill('.kt-lyed-name-in', 'Film nights'); await p.click('.kt-lyed [data-act="rename"]'); await sleep(150);
    ok(`${lang}: Rename — the layout in use renamed in the editor, written only by Done`, (await p.$$eval('.kt-lyed [data-profile]', (bs) => bs.map((b) => b.textContent).join())) === 'Film nights' && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).pcProfiles.map((x) => x.name).join())) === 'Film night');
    await p.click('.kt-lyed [data-act="export"]'); await sleep(200);
    const saved = await p.evaluate(() => window.__saved);
    ok(`${lang}: Export — a file named after it, holding its places`, saved?.name === 'Film nights.json' && JSON.parse(saved.text).places.some((x) => x.id === 'play-pause' && x.slot === 'bottom-center'), saved?.name);
    await p.setInputFiles('.kt-lyed input[type=file]', { name: 'Film nights.json', mimeType: 'application/json', buffer: Buffer.from(saved.text) }); await sleep(250);
    ok(`${lang}: Import — read back as a layout of its own, chosen, the same places`, (await p.$$eval('.kt-lyed [data-profile]', (bs) => bs.map((b) => `${b.textContent}:${b.getAttribute('aria-pressed')}`).join())) === 'Film nights:false,Film nights 2:true' && (await slotIds(p, '[data-drop-slot="bottom-center"]')) === 'prev,seek-back,play-pause,seek-forward,next');
    await p.setInputFiles('.kt-lyed input[type=file]', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await sleep(200);
    ok(`${lang}: Import of another file — refused, nothing added`, (await p.$$eval('.kt-lyed [data-profile]', (bs) => bs.length)) === 2);
    if (SHOTS && lang === 'en') await p.screenshot({ path: path.join(SHOTS, 'pc1258-en-6-imported.png') });
    if (SHOTS && lang === 'ar') await p.screenshot({ path: path.join(SHOTS, 'pc1258-ar-6-imported.png') });
    await p.keyboard.press('Escape'); await sleep(150);
    ok(`${lang}: Escape — the rename and the import left unsaved, as Cancel promises`, (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.player')).pcProfiles.map((x) => x.name).join())) === 'Film night');
    // ---- Back (a mouse's back button) cancels the editor, not the player under it
    await editor(p); await p.click('.kt-lyed [data-shell="minimal"]'); await p.evaluate(() => window.dispatchEvent(new MouseEvent('mouseup', { button: 3, bubbles: true, cancelable: true }))); await sleep(250);
    ok(`${lang}: Back — the editor shut, the player still open, nothing changed`, await p.evaluate(() => !document.querySelector('.kt-lyed') && !!document.querySelector('.kt-player .pcx-g-c .pcx-play')));
    // ---- thirty saved layouts: a 31st refused with a word, none of the others dropped
    await editor(p);
    for (let i = 2; i <= 30; i++) { await p.fill('.kt-lyed-name-in', `L${i}`); await p.press('.kt-lyed-name-in', 'Enter'); }
    await p.fill('.kt-lyed-name-in', 'L31'); await p.press('.kt-lyed-name-in', 'Enter'); await sleep(150);
    const full = await p.$$eval('.kt-lyed [data-profile]', (bs) => bs.map((b) => b.textContent)); const said = await p.evaluate(() => [...document.querySelectorAll('.toast')].map((x) => x.textContent).join());
    ok(`${lang}: a 31st layout refused — the first still there, a toast says why`, full.length === 30 && full[0] === 'Film night' && !full.includes('L31') && /30|٣٠/.test(said), { n: full.length, said });
    await p.keyboard.press('Escape'); await sleep(150);
    if (SHOTS && lang === 'en') { await editor(p); await p.click('.kt-lyed [data-drag-id="speed"]'); await p.screenshot({ path: path.join(SHOTS, 'pc1258-en-4-centred-selected.png') }); await p.keyboard.press('Escape'); }
    // ---- Reset: the classic layout again, no saved slots
    await editor(p); await p.click('.kt-lyed [data-act="reset"]'); await p.click('.kt-lyed [data-act="done"]'); await sleep(200);
    const r = await p.evaluate(() => ({ P: JSON.parse(localStorage.getItem('kt.player')), left: !!document.querySelector('.kt-player .pcx-g-l .pcx-play') }));
    ok(`${lang}: Reset — the classic layout, nothing saved per slot`, !r.P.pcSlots && r.left, r.P.pcSlots?.length);
    await ctx.close();
  }
  if (SHOTS) { const { p, ctx } = await open('en', 900); await editor(p); await p.screenshot({ path: path.join(SHOTS, 'pc900-en-5-narrow.png') }); await ctx.close(); }
  ok('no page errors', errors.length === 0, errors);
  await br.close(); web.close(); end();
})().catch((e) => { console.error(e); process.exit(1); });
