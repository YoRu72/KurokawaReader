// node tests/epdlbutton.cjs en|ar [--shots dir] (EPDL): the episode download ring on a series' rows and a film's button
// (TV & Movies, the catalogue stubbed, the desktop bridge faked with a task in each state): six rows — idle, waiting,
// downloading 42%, paused, downloaded (Play in the ring's place), failed — each with its state and its label (digits through the interface's,
// eastern in this Arabic run), the ring drawn from the inline start (mirrored in RTL), the cross on focus, the badges;
// a tap on each does its thing (start, the delete sheet, resume; a downloaded one's options in its menu); a phone shows the idle ring with a
// 40 px target; the film's button labelled. Screenshots of a computer's and a phone's page when --shots is given.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const si = process.argv.indexOf('--shots'); const SHOTS = si > 0 ? process.argv[si + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
const cors = { 'access-control-allow-origin': '*' };
const NAMES = ['Idle', 'Waiting', 'Running', 'Paused', 'Done', 'Failed'];
const SERIES = { id: 'tt1234567', imdb_id: 'tt1234567', type: 'series', name: 'Night Shift', poster: '', releaseInfo: '2020–', genres: ['Drama'], description: 'A hospital at night.',
  videos: NAMES.map((n, i) => ({ id: `tt1234567:1:${i + 1}`, season: 1, episode: i + 1, name: n, released: `2020-01-0${i + 1}T00:00:00.000Z` })) };
const MOVIE = { id: 'tt7777777', imdb_id: 'tt7777777', type: 'movie', name: 'Long Night', poster: '', releaseInfo: '2021', genres: ['Drama'], description: 'A film.' };
const STATES = [null, 'queued', 'downloading', 'paused', 'done', 'failed'];
const L = LANG === 'ar'
  ? { pct: '٤٢', start: 'تنزيل', cancel: 'جارٍ التنزيل: ٤٢٪ · انقر للإلغاء', paused: 'متوقف مؤقتًا عند ٤٢٪ · انقر للاستئناف', retry: 'فشل التنزيل · انقر لإعادة المحاولة', fail: 'فشل' }
  : { pct: '42', start: 'Download', cancel: 'Downloading 42% · tap to cancel', paused: 'Paused at 42% · tap to resume', retry: 'Download failed · tap to retry', fail: 'Failed' };
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch();
  const errors = []; const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok || x === undefined ? '' : JSON.stringify(x)); if (!ok) errors.push(what); };
  const page = async (vp, phone) => {
    const ctx = await br.newContext({ viewport: vp, ...(phone ? { isMobile: true, hasTouch: true } : {}) }); const p = await ctx.newPage();
    p.on('pageerror', (e) => errors.push(e.message));
    await p.route(/raw\.githubusercontent\.com/, (r) => r.fulfill({ status: 404 }));
    await p.route(/^https:\/\/(cinemeta-catalogs|api\.tvmaze|static\.tvmaze|episodes\.metahub|torrentio|[^/]*opensubtitles)/, (r) => r.fulfill({ headers: cors, json: {} }));
    await p.route('https://v3-cinemeta.strem.io/**', (r) => r.fulfill({ headers: cors, json: { meta: r.request().url().includes('/movie/') ? MOVIE : SERIES } }));
    await p.addInitScript(([lang, STATES]) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['tv'], uiMode: 'dark' }));
      if (lang === 'ar') localStorage.setItem('kr.visual', JSON.stringify({ arDigits: 'eastern' }));
      const task = (id, state, meta) => ({ id, kind: 'torrent', name: `Night.Shift.${id}.1080p.mkv`, source: { magnet: 'magnet:?xt=urn:btih:' + 'a'.repeat(40) }, dir: '/d', state, done: state === 'done' ? 100 : 42, total: 100, downSpeed: state === 'downloading' ? 2e6 : 0, upSpeed: 0, files: [{ index: 0, path: `Night.Shift.${id}.mkv`, size: 100, done: 42, priority: 1 }], meta });
      const tasks = STATES.map((s, i) => (s ? task('t' + (i + 1), s, { imdbId: 'tt1234567', title: 'Night Shift', season: 1, episode: i + 1 }) : null)).filter(Boolean);
      tasks.push(task('mv', 'downloading', { imdbId: 'tt7777777', title: 'Long Night' }));
      window.__added = []; window.__resumed = [];
      window.kurokawaTools = { platform: 'desktop', available: true, os: 'linux', ready: async () => ({}), list: async () => tasks, add: async (o) => { window.__added.push(o); return { id: 'n' + window.__added.length, name: 'x', ...o }; }, pause: async () => {}, resume: async (id) => { window.__resumed.push(id); }, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, open: async () => {}, defaultDir: async () => '/d', pickDir: async () => '/x', onTasks: (cb) => { cb(tasks); return () => {}; } };
    }, [LANG, STATES]);
    return p;
  };
  // (The rows in two pictures: from the first, and up to the last.)
  const shots = async (p, kind) => { for (const [n, se, block] of [[1, '1:1', 'start'], [2, '1:6', 'end']]) { await p.$eval(`.ep-row[data-se="${se}"]`, (e, b) => e.scrollIntoView({ block: b }), block); await p.waitForTimeout(150); await p.screenshot({ path: path.join(SHOTS, `tv-rows-${kind}-${LANG}-${n}.png`) }); } };
  const series = `http://127.0.0.1:${port}/#/tv/series/tt1234567`; const movie = `http://127.0.0.1:${port}/#/tv/movie/tt7777777`;
  // A computer.
  let p = await page({ width: 1280, height: 720 });
  await p.goto(series); await p.waitForSelector('.ep-row .ep-dl'); await p.waitForTimeout(300);
  const rows = await p.$$eval('.ep-row', (r) => r.map((x) => { const b = x.querySelector('.ep-dl'); return { st: b?.dataset.st, label: b?.getAttribute('aria-label'), pct: b?.querySelector('.ep-dl-pct')?.textContent, badge: x.querySelector('.ep-badge.dl')?.className ?? '', badgeText: x.querySelector('.ep-badge.dl')?.textContent ?? '' }; }));
  // (The downloaded one: Play in the ring's place — what is here is played —, and its badge still says it is here.)
  const first = await p.$$eval('.ep-row', (r) => r.map((x) => { const b = x.querySelector('.ep-actions > button'); return b.classList.contains('ep-dl') ? b.dataset.st : b.dataset.icon; }));
  check('six rows, one per state', JSON.stringify(first) === JSON.stringify(['none', 'queued', 'downloading', 'paused', 'play', 'failed']) && rows.filter((r) => r.st).length === 5 && !!rows[4].badgeText, { first, rows: rows.map((r) => r.st), badge: rows[4].badgeText });
  check('labels', rows[0].label === L.start && rows[2].label === L.cancel && rows[3].label === L.paused && rows[5].label === L.retry, rows.map((r) => r.label));
  check('the percentage in the ring, through the interface\'s digits', rows[2].pct === L.pct, rows[2].pct);
  check('badges: failed and paused read so', /fail/.test(rows[5].badge) && rows[5].badgeText === L.fail && /paused/.test(rows[3].badge) && !/%|٪/.test(rows[3].badgeText), [rows[3], rows[5]]);
  check('the ring before the play button', await p.$$eval('.ep-row', (r) => r.filter((x) => x.dataset.se !== '1:5').every((x) => { const b = x.querySelector('.ep-dl'); return b && b.nextElementSibling && b.nextElementSibling.matches('button[data-icon=play]'); })));
  const tf = await p.$eval('.ep-row[data-se="1:3"] .ep-dl-ring', (e) => getComputedStyle(e).transform);
  const c = Number(tf.match(/matrix\(([^)]+)\)/)[1].split(',')[2]);
  check(`the ring fills from the inline start (${LANG === 'ar' ? 'mirrored' : 'clockwise'})`, LANG === 'ar' ? c < 0 : c > 0, tf);
  const dash = await p.$eval('.ep-row[data-se="1:3"] .ep-dl-arc', (e) => [Number(e.getAttribute('stroke-dasharray')), Number(e.getAttribute('stroke-dashoffset'))]);
  check('42% of the ring drawn', Math.abs(dash[1] / dash[0] - 0.58) < 0.01, dash);
  check('an idle row\'s ring hidden until the row is hovered (a mouse)', await p.$eval('.ep-dl[data-st=none]', (e) => getComputedStyle(e).opacity) === '0');
  await p.focus('.ep-dl[data-st=downloading]'); await p.waitForTimeout(250);
  check('focus: the cross, not the number', await p.$eval('.ep-dl[data-st=downloading]', (b) => getComputedStyle(b.querySelector('.ep-dl-x')).opacity === '1' && getComputedStyle(b.querySelector('.ep-dl-pct')).opacity === '0'));
  if (SHOTS) { await p.hover('.ep-row[data-se="1:1"]'); await shots(p, 'pc'); }
  // Taps.
  await p.click('.ep-dl[data-st=downloading]'); await p.waitForSelector('.sheet:has(.btn.danger), .sheet .ep-del-opts', { timeout: 4000 }).catch(() => undefined);
  check('downloading: a tap opens the delete sheet', await p.$$eval('.sheet', (s) => s.some((x) => x.querySelector('.danger'))));
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  await p.click('.ep-dl[data-st=paused]'); await p.click('.ep-dl[data-st=failed]'); await p.waitForTimeout(200);
  check('paused and failed: a tap resumes', JSON.stringify(await p.evaluate(() => window.__resumed)) === '["t4","t6"]', await p.evaluate(() => window.__resumed));
  await p.click('.ep-row[data-se="1:5"] .ep-actions > [data-icon=more]'); await p.waitForSelector('.ep-menu .dest-row', { timeout: 4000 }).catch(() => undefined);
  const held = await p.$$eval('.ep-menu .dest-row', (r) => r.map((x) => x.innerText.trim()));
  check('done: its menu holds its options, Play and Delete among them (no «Download the best release» there)', held.length > 0 && (await p.$$eval('.ep-menu .dest-row', (r) => ['play', 'trash'].every((a) => r.some((x) => x.dataset.act === a)))) && !held.some((x) => /best release|أفضل/.test(x)), held);
  await p.evaluate(() => document.querySelectorAll('.sheet, .sheet-scrim, .scrim').forEach((e) => e.remove()));
  await p.hover('.ep-row[data-se="1:1"]'); await p.click('.ep-dl[data-st=none]'); await p.waitForTimeout(400);
  check('idle: a tap starts finding the best release', await p.$$eval('.toast', (t) => t.length > 0));
  // The film.
  await p.goto(movie); await p.waitForSelector('.tv-movie .ep-dl'); await p.waitForTimeout(300);
  const mv = await p.$eval('.tv-movie .ep-dl', (b) => ({ st: b.dataset.st, l: b.querySelector('.ep-dl-l')?.textContent, prev: !!b.closest('.tv-actions')?.querySelector(':scope > .btn.primary'), h: b.getBoundingClientRect().height }));
  check('the film\'s button under Play, labelled', mv.st === 'downloading' && mv.l === L.cancel && mv.prev && mv.h >= 40, mv);
  check('the film\'s old «Download the best» button gone', !(await p.$$eval('.tv-movie .btn.tonal', (b) => b.some((x) => x.querySelector('svg') && /best/i.test(x.textContent)))));
  if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `tv-movie-pc-${LANG}.png`) });
  await p.context().close();
  // A phone.
  p = await page({ width: 360, height: 800 }, true);
  await p.goto(series); await p.waitForSelector('.ep-row .ep-dl'); await p.waitForTimeout(300);
  const ph = await p.$$eval('.ep-row .ep-dl', (b) => b.map((x) => { const r = x.getBoundingClientRect(); return { o: getComputedStyle(x).opacity, w: r.width, h: r.height, right: r.right, vw: innerWidth }; }));
  check('phone: every ring shown, idle too', ph.every((x) => x.o === '1'), ph);
  const tx = await p.$$eval('.ep-row', (r) => r.map((x) => ({ w: x.querySelector('.ep-title').getBoundingClientRect().width, pic: x.querySelector('.ep-pic').getBoundingClientRect().width, badge: x.querySelector('.ep-badge.dl')?.textContent ?? null })));
  check('phone: the same picture as an anime\'s row, the title given the room', tx.every((x) => x.pic >= 70 && x.pic <= 96 && x.w >= 130), tx);
  check('phone: the badge kept for screen readers', tx.slice(1).every((x) => !!x.badge), tx);
  check('phone: a 40 px target, inside the screen', ph.every((x) => x.w >= 40 && x.h >= 40 && x.right <= x.vw), ph);
  if (SHOTS) { await shots(p, 'phone'); await p.goto(movie); await p.waitForSelector('.tv-movie .ep-dl'); await p.waitForTimeout(300); await p.$eval('.tv-movie', (e) => e.scrollIntoView()); await p.screenshot({ path: path.join(SHOTS, `tv-movie-phone-${LANG}.png`) }); }
  await p.context().close();
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
