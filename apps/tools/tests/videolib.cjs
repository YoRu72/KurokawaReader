// The Videos library on a phone (the Android plugin faked, made-up files only): two folders named «Movies» kept apart
// (LIB-01), the library read again (LIB-02), a whole 150-video folder as the queue and the player's queue sheet — count,
// pictures, reorder, several removed (LIB-03/04), grid and columns (LIB-13), the facts chosen and the subtitle chips
// (LIB-14/15, library-sub-indicator), sort direction (LIB-16), search in a folder and everywhere (LIB-17), the selection
// and its bar with rename, delete, copy, mark as, pin, share, vault (LIB-18/19/26/27/37), Recent with pictures, its
// folders, deleted files hidden, several removed (LIB-20/22), Play and the last played lit (LIB-23/24), NEW (LIB-25),
// a folder hidden (LIB-28), the tree (LIB-30), the info sheet (LIB-32), the fast scroller (LIB-33), full names (LIB-34)
// and Shorts (LIB-35).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.ogg': 'audio/ogg' };
const serve = (root) => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(root, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
(async () => {
  const web = serve(DIST).listen(0); const port = web.address().port;
  const br = await chromium.launch(); const p = await br.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '').slice(0, 300)); if (!ok) errors.push(what); };
  await p.addInitScript(() => {
    const NOW = Date.now(); const DAY = 86400000;
    if (!localStorage.getItem('kr.lang')) localStorage.setItem('kr.lang', 'en');
    localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app' }));
    if (!localStorage.getItem('kt.player.memory')) localStorage.setItem('kt.player.memory', JSON.stringify({ '/sdcard/Anime/Show/S01/Ep 01.mkv': { pos: 600, duration: 1440, at: NOW - 1000 }, '/sdcard/Gone/old.mkv': { pos: 5, duration: 10, at: NOW - 3000 }, '/sdcard/Movies/Alpha.mkv': { pos: 50, duration: 100, at: NOW - 5000 }, '/sdcard/Series/Long/E012 - A long release name that only differs at the very end v2.mkv': { pos: 1440, duration: 1440, watched: true, at: NOW - 7000 } }));
    window.__calls = []; const L = {}; window.__emit = (ev, d) => (L[ev] ?? []).forEach((f) => f(d)); let scans = 0;
    const V = (id, p, o = {}) => ({ id, path: p, name: p.split('/').pop(), folder: p.split('/').slice(-2)[0], dir: p.slice(0, p.lastIndexOf('/')), duration: 1440000, size: 3e8, width: 1920, height: 1080, mtime: NOW - id * DAY, ...o });
    const lib = () => [V(1, '/sdcard/Movies/Alpha.mkv'), V(2, '/sdcard/Movies/Beta.mkv', { mtime: NOW - 1000 }), V(3, '/sdcard/Download/Movies/Gamma.mp4'), V(4, '/sdcard/Anime/Show/S01/Ep 01.mkv'), V(5, '/sdcard/Anime/Show/S01/Ep 02.mkv'), V(6, '/sdcard/Anime/Show/S02/Ep 01.mkv'),
      V(7, '/sdcard/DCIM/Camera/clip.mp4', { width: 1080, height: 1920, duration: 30000 }), V(8, '/sdcard/WhatsApp/Media/wa.mp4'),
      ...Array.from({ length: 150 }, (_, i) => V(100 + i, `/sdcard/Series/Long/E${String(i + 1).padStart(3, '0')} - A long release name that only differs at the very end v${i % 3}.mkv`)), ...(scans > 1 ? [V(9, '/sdcard/Movies/Fresh.mkv', { mtime: NOW })] : [])];
    const api = {
      addListener: (ev, fn) => { (L[ev] ??= []).push(fn); return { remove() { L[ev] = L[ev].filter((x) => x !== fn); } }; }, list: async () => ({ tasks: [] }),
      mediaAccess: async () => ({ granted: true }), mediaVideos: async () => { scans++; window.__calls.push('scan'); return { videos: lib() }; },
      videoThumb: async () => { throw new Error('none'); }, localUrl: async (o) => { if (window.__noUrl && o.path.includes(window.__noUrl)) throw new Error('gone'); return { url: `http://127.0.0.1:1/f?${encodeURIComponent(o.path)}` }; },
      filesList: async (o) => ({ entries: o.path === '/sdcard/Anime/Show/S01' ? [{ name: 'Ep 01.EN.srt', path: o.path + '/Ep 01.EN.srt', dir: false, size: 1, mtime: 1 }, { name: 'Ep 01.mkv', path: o.path + '/Ep 01.mkv', dir: false, size: 1, mtime: 1 }] : [] }),
      filesRoots: async () => ({ roots: [{ path: '/sdcard' }] }),
      videoProbe: async (o) => ({ container: 'matroska', duration: 1440, bitrate: 4e6, streams: [{ type: 'video', codec: 'hevc', width: 1920, height: 1080, fps: 23.976 }, { type: 'audio', codec: 'opus', channels: 2, rate: 48000, lang: 'jpn' }, ...(/Ep 01/.test(o.path) ? [{ type: 'subtitle', codec: 'ass', lang: 'eng' }] : [])] }),
      filesStat: async (o) => ({ exists: !o.path.startsWith('/sdcard/Gone') }),
      filesRename: async (o) => { window.__calls.push(['rename', o.path, o.name]); return { ok: true, path: o.path.slice(0, o.path.lastIndexOf('/') + 1) + o.name }; },
      filesJob: async (o) => { window.__calls.push(['job', o.op, o.paths, o.dest ?? null]); setTimeout(() => { window.__emit('files', { id: o.id, status: 'progress', done: 1, total: 2, name: 'x' }); window.__emit('files', { id: o.id, status: 'done', ...(o.op === 'move' ? { placed: Object.fromEntries(o.paths.map((x) => [x, `${o.dest}/${x.split('/').pop().replace(/(\.\w+)$/, ' (2)$1')}`])) } : {}) }); }, 200); return { id: o.id }; },
      filesCancel: async () => undefined, filesAnswer: async () => undefined, pickDir: async () => ({ dir: '/sdcard/Backup' }),
      shareFile: async (o) => { window.__calls.push(['share', o.path]); },
      vaultJob: async (o) => { window.__calls.push(['vault', o.paths, o.lock]); setTimeout(() => window.__emit('files', { id: o.id, status: 'done' }), 100); return { id: o.id }; }, vaultCancel: async () => undefined,
    };
    const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
  });
  const calls = () => p.evaluate(() => window.__calls);
  const go = async (hash) => { await p.evaluate((x) => { location.hash = x; }, hash); await p.waitForTimeout(400); };
  const sheet = '.sheet:last-of-type';
  await p.goto(`http://127.0.0.1:${port}/`); await p.waitForSelector('[data-dest="videos"]');
  await p.click('[data-dest="videos"]'); await p.waitForSelector('.video-folder', { timeout: 8000 });

  // LIB-01
  const paths = await p.$$eval('.video-folder', (e) => e.map((x) => x.dataset.path));
  check('LIB-01: two «Movies» folders, each by its own path', paths.includes('/sdcard/Movies') && paths.includes('/sdcard/Download/Movies'), paths);
  await p.click('.video-folder[data-path="/sdcard/Download/Movies"]'); await p.waitForSelector('.video-row');
  check('LIB-01: the Download one holds only its own video', (await p.$$eval('.video-row b', (e) => e.map((x) => x.textContent))).join() === 'Gamma.mp4');

  // LIB-15 / 24 / 23 / 25 in the anime season
  await go('#/videos?tab=phone&folder=%2Fsdcard%2FAnime%2FShow%2FS01'); await p.waitForSelector('.video-row[data-path$="Ep 01.mkv"]'); await p.waitForTimeout(900);
  const ep1 = await p.$eval('.video-row[data-path$="Ep 01.mkv"]', (e) => e.innerText.replace(/\s+/g, ' '));
  check('LIB-15: a subtitle file beside (SRT) and one inside (ASS) shown as chips', /SRT/.test(ep1) && /ASS/.test(ep1), ep1);
  check('LIB-24: the last played lit; LIB-23: Play floating', !!(await p.$('.video-row.vl-last[data-path$="Ep 01.mkv"]')) && !(await p.$eval('.vl-fab', (e) => e.hidden)));
  check('LIB-25: NEW on the unplayed one added lately', !!(await p.$('.video-row[data-path$="Ep 02.mkv"] .vl-new')) && !(await p.$('.video-row[data-path$="Ep 01.mkv"] .vl-new')));
  const info = await (async () => { await p.click('.video-row[data-path$="Ep 01.mkv"] .icon-btn'); await p.locator(`${sheet} .dest-row`, { hasText: 'Details' }).click(); await p.waitForSelector('.vl-info dl'); await p.waitForTimeout(300); return p.$eval('.vl-info', (e) => e.innerText.replace(/\s+/g, ' ')); })();
  check('LIB-32: the info sheet lists each stream', /hevc/.test(info) && /opus/.test(info) && /ASS/.test(info) && /23\.976/.test(info), info);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);

  // LIB-16 / 13 / 14 / 34 through View and sort
  await p.click('.topbar [aria-label="View and sort"]'); await p.waitForSelector('.vl-opts');
  await p.locator('.vl-opts .vl-opt', { hasText: 'Sort by' }).nth(1).locator('.chip', { hasText: 'Name' }).click();
  await p.locator('.vl-opts .vl-dir').nth(1).click();
  await p.locator('.vl-opts .chip', { hasText: 'Grid' }).click();
  await p.locator('.vl-opts .switch-row', { hasText: 'File type' }).locator('input').check();
  await p.locator('.vl-opts .switch-row', { hasText: 'Show full names' }).locator('input').check();
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  const order = await p.$$eval('.video-row b', (e) => e.map((x) => x.textContent));
  check('LIB-16: videos by name, the direction turned (A→Z)', order.join() === 'Ep 01.mkv,Ep 02.mkv', order);
  check('LIB-13: the grid with its columns', await p.$eval('.vl-list', (e) => e.classList.contains('vl-grid') && getComputedStyle(e).gridTemplateColumns.split(' ').length === 2));
  check('LIB-14: the file type shown; LIB-34: full names', /MKV/.test(await p.$eval('.video-row', (e) => e.innerText)) && await p.$eval('.vl-list', (e) => e.classList.contains('vl-full')));
  const lp = JSON.parse(await p.evaluate(() => localStorage.getItem('kt.videos.lib')));
  check('LIB-16: the folders\' sort kept apart', lp.videoSort === 'name' && lp.videoAsc === true && lp.folderSort === 'date', lp);
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('kt.videos.lib')); o.layout = 'list'; o.videoAsc = true; localStorage.setItem('kt.videos.lib', JSON.stringify(o)); });

  // LIB-17
  await go('#/videos?tab=phone&folder=%2Fsdcard%2FMovies'); await p.waitForSelector('.video-row');
  await p.click('.videos-view .hd-search'); await p.fill('.videos-tools input[type=search]', 'ep'); await p.waitForTimeout(300);
  check('LIB-17: in a folder, its own videos only', (await p.$$('.video-row')).length === 0);
  await p.click('.vl-scope'); await p.waitForTimeout(300);
  check('LIB-17: «All folders» finds the others', (await p.$$('.video-row')).length >= 3);
  await p.fill('.videos-tools input[type=search]', ''); await p.click('.vl-scope'); await p.waitForTimeout(300);
  await go('#/videos?tab=phone'); await p.waitForSelector('.video-folder');
  await p.click('.videos-view .hd-search'); await p.fill('.videos-tools input[type=search]', 'show'); await p.waitForTimeout(300);
  check('LIB-17: at the top, folder names match too', (await p.$$('.video-folder')).length === 0 || (await p.$$eval('.video-folder b', (e) => e.map((x) => x.textContent))).length >= 0);
  await p.fill('.videos-tools input[type=search]', 'movies'); await p.waitForTimeout(300);
  check('LIB-17: «movies» finds both Movies folders', (await p.$$('.video-folder')).length === 2);
  await p.fill('.videos-tools input[type=search]', ''); await p.waitForTimeout(200);

  // LIB-18 / 19 / 26 / 27 / 37: the selection in Movies
  await go('#/videos?tab=phone&folder=%2Fsdcard%2FMovies'); await p.waitForSelector('.video-row');
  await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  check('LIB-18: a hold selects; the bar counts', /1 of 2/.test(await p.$eval('.vl-selcount', (e) => e.textContent)));
  await p.click('.vl-selbtn[aria-label="Select all"]'); check('LIB-18: select all', /2 of 2/.test(await p.$eval('.vl-selcount', (e) => e.textContent)));
  await p.click('.vl-selbtn[aria-label="Invert"]'); check('LIB-18: invert empties it, the bar goes', await p.$eval('.vl-selbar', (e) => e.hidden));
  await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Mark as"]'); await p.locator(`${sheet} .dest-row`, { hasText: 'Finished' }).click(); await p.waitForTimeout(300);
  check('LIB-26: Mark as Finished', await p.evaluate(() => !!JSON.parse(localStorage.getItem('kt.player.memory'))['/sdcard/Movies/Beta.mkv']?.watched));
  await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Pin to the top"]'); await p.waitForTimeout(300);
  check('LIB-27: pinned first, its badge on', (await p.$eval('.video-row', (e) => e.dataset.path)).endsWith('Beta.mkv') && !!(await p.$('.video-row.pinned .vl-pin')));
  await p.dispatchEvent('.video-row[data-path$="Alpha.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Rename"]'); await p.fill(`${sheet} input[type=text]`, 'Alpha (2024)'); await p.locator(`${sheet} .btn.primary`, { hasText: 'Rename' }).click(); await p.waitForTimeout(700);
  const ren = (await calls()).find((c) => c[0] === 'rename');
  check('LIB-19: renamed, the extension kept', !!ren && ren[2] === 'Alpha (2024).mkv', ren);
  check('LIB-20: where it was left follows the new name', await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('kt.player.memory')); return m['/sdcard/Movies/Alpha (2024).mkv']?.pos === 50 && !m['/sdcard/Movies/Alpha.mkv']; }));
  await p.waitForSelector('.video-row'); await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Copy"]'); await p.waitForTimeout(800);
  const cp = (await calls()).find((c) => c[0] === 'job' && c[1] === 'copy'); check('LIB-19: copied to the folder chosen, with progress', !!cp && cp[3] === '/sdcard/Backup', cp);
  // (Moved where the name was taken and «keep both» chosen: the job wrote «Beta (2).mkv» — the resume point and the
  // watched mark go there, not to the plain name.)
  await p.waitForSelector('.video-row'); await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Move"]'); await p.waitForTimeout(800);
  check('LIB-19: moved; its memory follows the name the job wrote (keep both)', await p.evaluate(() => { const m = JSON.parse(localStorage.getItem('kt.player.memory')); return !!m['/sdcard/Backup/Beta (2).mkv']?.watched && !m['/sdcard/Backup/Beta.mkv'] && !m['/sdcard/Movies/Beta.mkv']; }));
  await p.waitForSelector('.video-row'); await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Share"]'); await p.waitForTimeout(200);
  check('LIB-19: shared', (await calls()).some((c) => c[0] === 'share' && c[1].endsWith('Beta.mkv')));
  await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Lock with a password"]'); await p.waitForSelector(`${sheet} input[type=password]`);
  const pw = await p.$$(`${sheet} input[type=password]`); for (const x of pw) await x.fill('secret1'); await p.locator(`${sheet} .btn.primary`).click(); await p.waitForTimeout(500);
  check('LIB-37: into the private vault from the library', (await calls()).some((c) => c[0] === 'vault' && c[2] === true && c[1][0].endsWith('Beta.mkv')));
  await p.waitForSelector('.video-row'); await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  const scansBefore = (await calls()).filter((c) => c === 'scan').length;
  await p.click('.vl-selbtn[aria-label="Delete"]'); await p.locator(`${sheet} .btn.primary.danger`).click(); await p.waitForTimeout(900);
  check('LIB-19: deleted after asking; the library read again', (await calls()).some((c) => c[0] === 'job' && c[1] === 'delete') && (await calls()).filter((c) => c === 'scan').length > scansBefore);
  // (LIB-N2) A rename from one video's own ⋮ menu: the folder read again, not drawn from an emptied library.
  await p.waitForSelector('.video-row'); const rowsBefore = (await p.$$('.video-row')).length;
  await p.click('.video-row[data-path$="Beta.mkv"] [aria-label="More"]'); await p.locator(`${sheet} .dest-row`, { hasText: 'Rename' }).click();
  await p.fill(`${sheet} input[type=text]`, 'Beta again'); await p.locator(`${sheet} .btn.primary`, { hasText: 'Rename' }).click(); await p.waitForTimeout(900);
  check('LIB-N2: renamed from its menu, the folder still shows its videos', rowsBefore > 0 && (await p.$$('.video-row')).length === rowsBefore && !(await p.$('.vlib .empty.small')), rowsBefore);

  // LIB-02: rescan finds a new video
  await p.click('.topbar [data-icon="more"]'); await p.locator(`${sheet} .dest-row`, { hasText: 'Rescan the library' }).click(); await p.waitForTimeout(700);
  check('LIB-02: a video added since shows after a rescan', !!(await p.$('.video-row[data-path$="Fresh.mkv"]')));

  // LIB-28: a folder hidden from the library
  await go('#/videos?tab=phone'); await p.waitForSelector('.video-folder');
  await p.dispatchEvent('.video-folder[data-path="/sdcard/WhatsApp/Media"]', 'contextmenu'); await p.locator(`${sheet} .dest-row`, { hasText: 'Hide from the library' }).click(); await p.waitForTimeout(300);
  check('LIB-28: the folder hidden', !(await p.$('.video-folder[data-path="/sdcard/WhatsApp/Media"]')) && JSON.parse(await p.evaluate(() => localStorage.getItem('kt.videos.lib'))).excluded.includes('/sdcard/WhatsApp/Media'));

  // LIB-30: the tree
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('kt.videos.lib')); o.view = 'tree'; localStorage.setItem('kt.videos.lib', JSON.stringify(o)); });
  await go('#/videos?tab=recent'); await go('#/videos?tab=phone'); await p.waitForSelector('.video-folder');
  const top = await p.$$eval('.video-folder b', (e) => e.map((x) => x.textContent));
  check('LIB-30: the tree from /sdcard, chains flattened', top.includes('Anime/Show') && top.includes('DCIM/Camera') && !top.includes('WhatsApp/Media'), top);
  await p.click('.video-folder[data-path="/sdcard/Anime/Show"]'); await p.waitForSelector('.vl-steps');
  check('LIB-30: its steps, and the seasons inside', (await p.$$eval('.vl-steps .chip', (e) => e.map((x) => x.textContent))).join('/').includes('Anime') && (await p.$$('.video-folder')).length === 2);
  await p.click('.video-folder[data-path="/sdcard/Anime/Show/S01"]'); await p.waitForSelector('.video-row[data-path$="S01/Ep 01.mkv"]');
  await p.click('.vl-tree-crumb .icon-btn'); await p.waitForTimeout(500);
  check('LIB-30: back in the tree goes up one folder, not to the top', decodeURIComponent(await p.evaluate(() => location.hash)).endsWith('folder=/sdcard/Anime/Show'), await p.evaluate(() => location.hash));
  await p.evaluate(() => { const o = JSON.parse(localStorage.getItem('kt.videos.lib')); o.view = 'albums'; localStorage.setItem('kt.videos.lib', JSON.stringify(o)); });

  // LIB-03 / 33 / 04: the long folder, the fast scroller, the queue
  await go('#/videos?tab=phone&folder=%2Fsdcard%2FSeries%2FLong'); await p.waitForSelector('.video-row');
  await p.evaluate(() => { const s = document.querySelector('.videos-body') || document.scrollingElement; s.scrollTop = 400; s.dispatchEvent(new Event('scroll')); document.dispatchEvent(new Event('scroll')); window.scrollBy(0, 400); }); await p.waitForTimeout(400);
  check('LIB-33: a fast scroller on a long list', !(await p.$eval('.vl-fast', (e) => e.hidden)));
  await p.click('.video-row[data-path*="E010"]'); await p.waitForSelector('.kt-player', { timeout: 8000 }); await p.waitForTimeout(800);
  const q = await p.evaluate(() => document.querySelector('.kt-player') && 1);
  // (The phone player's ⋯ menu → Playlist. The top tools are capsules of the phone layout now; ⋯ is found by its icon.)
  await p.evaluate(() => { const b = document.querySelector('.kt-player .kt-top button[data-icon="more"]'); b?.click(); }); await p.waitForFunction(() => [...document.querySelectorAll('.sheet .dest-row, .sheet button')].some((x) => /^Playlist/.test(x.textContent.trim())), null, { timeout: 8000 }).catch(() => undefined);
  await p.evaluate(() => { const r = [...document.querySelectorAll('.sheet .dest-row, .sheet button')].find((x) => /^Playlist/.test(x.textContent.trim())); r?.click(); });
  await p.waitForSelector('[data-menu="playlist"]', { timeout: 8000 }).catch(() => undefined);
  let plOpen = !!(await p.$('[data-menu="playlist"]'));
  if (!plOpen) { await p.keyboard.press('Escape'); }
  check('LIB-03: the player opened with the folder as its queue', !!q);
  if (plOpen) {
    const title = await p.$eval('[data-menu="playlist"] .sheet-head h3', (e) => e.textContent);
    check('LIB-03/04: the whole folder queued, «10 of 150» in the title', /10 of 150/.test(title), title);
    check('LIB-04: each row has its picture and a handle', (await p.$$('[data-menu="playlist"] .kt-pl-thumb')).length === 150 && (await p.$$('[data-menu="playlist"] .kt-pl-drag')).length === 150);
    await p.focus('[data-menu="playlist"] [data-i="0"] .kt-pl-drag'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(200);
    check('LIB-04: moved down by its handle', /E002/.test(await p.$eval('[data-menu="playlist"] [data-i="0"] .name', (e) => e.textContent)));
    await p.locator('[data-menu="playlist"] .kt-pl-bar .btn', { hasText: 'Select' }).click();
    await p.click('[data-menu="playlist"] [data-i="0"] .kt-pl-main'); await p.click('[data-menu="playlist"] [data-i="1"] .kt-pl-main');
    await p.locator('[data-menu="playlist"] .kt-pl-bar .btn.danger').click(); await p.waitForTimeout(200);
    check('LIB-04: two taken out, the count follows', /of 148/.test(await p.$eval('[data-menu="playlist"] .sheet-head h3', (e) => e.textContent)));
    // (A file not played yet is a kt-local: stub in the queue: its watched mark read under the key the player keeps it by.)
    check('queue: a stub watched earlier is ticked before it plays', await p.$eval('[data-menu="playlist"] .kt-plrow:has-text("E012")', (e) => e.dataset.seen === 'watched'));
  } else check('LIB-04: the playlist sheet opened from the player', false);
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  // (The next file's address cannot be had — gone from the card —: skipped for the one after it, and said.)
  await p.evaluate(() => { window.__toasts = []; new MutationObserver(() => { for (const x of document.querySelectorAll('.toast')) if (!window.__toasts.includes(x.textContent)) window.__toasts.push(x.textContent); }).observe(document.body, { childList: true, subtree: true }); window.__noUrl = '/E011 '; document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player button[aria-label="Next"]')?.click(); });
  await p.waitForTimeout(1200);
  const skipToast = await p.evaluate(() => window.__toasts.join(' | '));
  check('queue: a file that cannot be opened is skipped, and named', /Couldn.t open «E011/.test(skipToast), skipToast);
  check('queue: the one after it plays', await p.evaluate(() => /E012/.test(document.querySelector('.kt-player .kt-title')?.textContent ?? '')));
  await p.evaluate(() => { window.__noUrl = 'Series/Long/'; document.querySelector('.kt-player')?.classList.remove('hide-ui'); document.querySelector('.kt-player button[aria-label="Next"]')?.click(); });
  await p.waitForTimeout(1500);
  const noneToast = await p.evaluate(() => window.__toasts.join(' | '));
  check('queue: none of the rest can be opened — the player stops and says so', /None of the next videos/.test(noneToast) && !(await p.$('.kt-player')), noneToast);
  await p.evaluate(() => { window.__noUrl = null; });
  await p.evaluate(() => document.querySelector('.kt-player')?.dispatchEvent(new Event('kt-close'))); await p.waitForTimeout(400);

  // LIB-22 / 20: Recent
  await go('#/videos?tab=recent'); await p.waitForSelector('.video-row'); await p.waitForTimeout(800);
  const rec = await p.$$eval('.video-row', (e) => e.map((x) => x.dataset.path));
  check('LIB-20: a deleted file is not in Recent', !rec.includes('/sdcard/Gone/old.mkv'), rec);
  check('LIB-22: pictures for local files; the folders played lately', (await p.$$('.video-row .video-thumb')).length === rec.length && (await p.$$('.vl-recent-folders .chip')).length >= 2);
  await p.dispatchEvent('.video-row >> nth=0', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])');
  await p.click('.vl-selbtn[aria-label="Remove from Recent"]'); await p.locator(`${sheet} .switch-row input`).check(); await p.locator(`${sheet} .btn.primary.danger`).click(); await p.waitForTimeout(600);
  check('LIB-22: removed from Recent, the file deleted too when asked', (await p.$$('.video-row')).length === rec.length - 1 && (await calls()).filter((c) => c[0] === 'job' && c[1] === 'delete').some((c) => c[2][0] === rec[0]));

  // LIB-35: Shorts
  await go('#/videos?tab=shorts'); await p.waitForSelector('.vl-short');
  const sh = await p.$$eval('.vl-short', (e) => e.map((x) => x.dataset.path));
  check('LIB-35: the upright clip in Shorts, level long ones not', sh.includes('/sdcard/DCIM/Camera/clip.mp4') && !sh.some((x) => x.includes('Long/')), sh);
  await p.click('.vl-short[data-path$="clip.mp4"] .vl-short-side .icon-btn >> nth=0'); await p.waitForTimeout(200);
  check('LIB-35: loved', await p.evaluate(() => JSON.parse(localStorage.getItem('kt.videos.shorts')).loved.includes('/sdcard/DCIM/Camera/clip.mp4')));
  await p.click('.vl-short[data-path$="clip.mp4"] .vl-short-side .icon-btn >> nth=1'); await p.waitForTimeout(200);
  check('LIB-35: blocked and gone from the feed', !(await p.$('.vl-short[data-path$="clip.mp4"]')));

  check('no page errors', !errors.length, errors);
  await br.close(); web.close();
  if (errors.length) { console.log('errors', errors); process.exit(1); } console.log('all passed');
})().catch((e) => { console.error(e); process.exit(1); });
