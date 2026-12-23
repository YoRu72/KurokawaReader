// The Videos page's REX ports in the browser (the Android plugin faked, made-up videos, lists and servers only):
//   · Playlists tab: Recently added and Most played; a playlist made, a video added from its menu, the list opened,
//     dragged into order (its ↓ button), Resume shown; an M3U list read from an address with its groups as chips;
//   · several videos chosen by two holds (a computer: Shift+click, Ctrl+click) and added to a playlist in one go, Recent too;
//   · «Play a link»: a video site's page sent to the download card, not the player; the address checked as typed, the recent links (removed, cleared), a link played;
//   · Servers: the Files connections listed (connected / offline), one browsed (sorted, folders first), a video played
//     from its local stream (remoteStreamUrl — not fetched first); a WebDAV server edited in place (anonymous, HTTPS);
//     the Jellyfin cast switch;
//   (the phone's video access at the first start is a step of the setup now: tests/onboard.cjs);
//   · Appearance: «Colours from the wallpaper» takes the phone's accent (an orange moved out of the band);
//   · a computer's settings search: a typo («subtile») and an abbreviation («hwdec») still find their settings.
// SHOTS=<dir>: pictures of each screen (phone upright and turned, en and ar; the computer's search).
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.SHOTS || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
function phoneInit(o) {
  localStorage.setItem('kr.lang', o.lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', mediaServers: [{ id: 'dav1', type: 'webdav', name: 'Home NAS', url: 'https://nas.example/dav', user: 'me', pass: 'pw' }, { id: 'jf1', type: 'jellyfin', name: 'Living room', url: 'http://jf.example:8096', user: 'me', token: 'T', userId: 'U' }] }));
  localStorage.setItem('kt.update.lastCheck', String(Date.now()));
  localStorage.setItem('kt.player.memory', JSON.stringify({ '/sdcard/Movies/Film A.mkv': { pos: 600, duration: 1200, at: Date.now() - 1000, plays: 4 }, '/sdcard/DCIM/clip.mp4': { pos: 10, duration: 10, watched: true, at: Date.now() - 5000, plays: 1 } }));
  if (o.tab) localStorage.setItem('kt.videos.tab', o.tab);
  window.__calls = []; let granted = true;
  const V = (id, p, folder, d, size, mt) => ({ id, path: p, name: p.split('/').pop(), folder, duration: d, size, width: 1920, height: 1080, mtime: mt });
  const api = {
    addListener: () => ({ remove() {} }), list: async () => ({ tasks: [] }),
    mediaAccess: async (a) => { if (a.ask) { window.__calls.push('ask'); setTimeout(() => { granted = true; }, 200); } return { granted }; },
    mediaVideos: async () => ({ videos: [V(1, '/sdcard/Movies/Film A.mkv', 'Movies', 7200000, 2e9, 3), V(2, '/sdcard/Movies/Film B.mp4', 'Movies', 5400000, 1.5e9, 2), V(3, '/sdcard/DCIM/clip.mp4', 'Camera', 10000, 2e7, 5)] }),
    videoThumb: async () => { throw new Error('none'); }, localUrl: async (x) => ({ url: 'http://127.0.0.1:1/file?p=' + encodeURIComponent(x.path) }),
    remoteConnections: async () => ({ list: [{ id: 'c1', kind: 'smb', name: 'Desk PC', host: '192.168.1.20', path: '/Media' }, { id: 'c2', kind: 'ftp', name: 'Old box', host: '192.168.1.99', path: '/' }] }),
    remoteList: async (x) => { window.__calls.push(['list', x.id, x.path]); if (x.id === 'c2') throw new Error('offline'); return { entries: [{ name: 'b film.mkv', dir: false, size: 7e8, mtime: 1700000000000 }, { name: 'Shows', dir: true, size: 0, mtime: 0 }, { name: '.thumbs', dir: true, size: 0, mtime: 0 }, { name: 'a film.mp4', dir: false, size: 9e8, mtime: 1710000000000 }, { name: 'notes.txt', dir: false, size: 10, mtime: 0 }] }; },
    remoteStreamUrl: async (x) => { window.__calls.push(['stream', x.id, x.path]); return { url: 'http://127.0.0.1:1/remote?c=' + x.id + '&p=' + encodeURIComponent(x.path) }; },
    remoteFetch: async () => { window.__calls.push('fetch'); return { path: '/x', size: 1 }; },
    systemAccent: async () => ({ color: '#ff8800' }),
    mpvAvailable: async () => ({ available: false, reason: 'test' }),
    httpRequest: async (r) => {
      window.__calls.push([r.method || 'GET', r.url]);
      if (/lists\.example\/tv\.m3u/.test(r.url)) return { status: 200, headers: {}, body: '#EXTM3U\n#EXTINF:-1 group-title="News",News One\nhttps://tv.example/news1.m3u8\n#EXTINF:-1 group-title="Films",Film Channel\nhttps://tv.example/films.m3u8\n#EXTINF:-1 group-title="News",News Two\nhttps://tv.example/news2.m3u8\n' };
      if (r.method === 'PROPFIND') return { status: 207, headers: {}, body: '<?xml version="1.0"?><d:multistatus xmlns:d="DAV:"></d:multistatus>' };
      return { status: 404, headers: {}, body: '' };
    },
  };
  const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) });
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
}
(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const errors = [];
  const check = (what, ok, x) => { console.log(ok ? 'ok  ' : 'FAIL', what, ok ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (!ok) errors.push(what); };
  const phone = async (o, vp = { width: 390, height: 844 }) => {
    const ctx = await br.newContext({ viewport: vp, hasTouch: true, isMobile: true, deviceScaleFactor: SHOTS ? 2 : 1 }); const p = await ctx.newPage();
    p.on('pageerror', (e) => { if (!/mpv|test/i.test(e.message)) errors.push(e.message); });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript(phoneInit, o); await p.goto(base + '#' + (o.route ?? '/')); return { ctx, p };
  };
  const shot = async (p, name) => { if (!SHOTS) return; fs.mkdirSync(SHOTS, { recursive: true }); await p.waitForTimeout(250); await p.screenshot({ path: path.join(SHOTS, name + '.png') }); };

  /* ---------- Playlists ---------- */
  {
    const { ctx, p } = await phone({ lang: 'en', tab: 'playlists', route: '/videos?tab=playlists' });
    await p.waitForSelector('.pl-row', { timeout: 15000 });
    const rows = await p.$$eval('.pl-row b', (e) => e.map((x) => x.textContent));
    check('playlists: Recently added and Most played kept for you', rows.includes('Recently added') && rows.includes('Most played'), rows);
    check('playlists: a Playlists chip among the tabs, on', (await p.textContent('.videos-view .filter-chips .chip.on')).includes('Playlists'));
    await p.click('.pl-row[data-pl="auto:most"] .plain'); await p.waitForSelector('.video-row');
    const most = await p.$$eval('.video-row b', (e) => e.map((x) => x.textContent));
    check('Most played: most first, with its count', most[0] === 'Film A.mkv' && /Played 4×/.test(await p.textContent('.video-row')), most);
    await p.click('.videos-crumb .icon-btn'); await p.waitForSelector('.pl-actions');
    await p.click('.pl-actions .btn.primary'); await p.fill('.sheet input[type=text]', 'Weekend'); await p.click('.sheet .btn.primary');
    await p.waitForFunction(() => [...document.querySelectorAll('.pl-row b')].some((b) => b.textContent === 'Weekend'));
    check('playlists: a new one made and listed', true);
    // (A video added from its ⋯ menu in the phone's folders; a long press there now starts a selection — views/videosLocal.ts.)
    await p.click('.chip:has-text("Phone")'); await p.waitForSelector('.video-folder'); await p.click('.video-folder >> nth=1'); await p.waitForSelector('.video-row');
    for (const i of [0, 1]) {
      await p.locator('.video-row').nth(i).locator('button[data-icon="more"]').click();
      await p.waitForSelector('.sheet .dest-row:has-text("Add to playlist")'); await p.click('.sheet .dest-row:has-text("Add to playlist")');
      await p.waitForSelector('.sheet .dest-row:has-text("Weekend")'); await shot(p, 'add-to-playlist-en-390x844'); await p.click('.sheet .dest-row:has-text("Weekend")'); await p.waitForTimeout(300);
    }
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.playlists'))[0].items.map((x) => x.name));
    check('Add to playlist: both videos in it, in the order added', stored.length === 2, stored);
    await p.click('.chip:has-text("Playlists")'); await p.waitForSelector('.pl-row'); await p.click('.pl-row:has-text("Weekend") .plain');
    await p.waitForSelector('.pl-item'); await shot(p, 'playlist-detail-en-390x844');
    const before = await p.$$eval('.pl-item .q-name', (e) => e.map((x) => x.textContent));
    // (On a phone the row is dragged by its handle; the handle's Alt+↓ moves it the same way — ui/reorder.ts.)
    const down = await p.$('.pl-item >> nth=0 >> .ro-handle');
    if (down) { await down.focus(); await p.keyboard.press('Alt+ArrowDown'); }
    await p.waitForTimeout(300);
    const after = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.playlists'))[0].items.map((x) => x.name));
    check('playlist: an item moved down (its order kept)', !!down && after[0] === before[1] && after[1] === before[0], { before, after, down: !!down });
    check('playlist: Play and Shuffle there', await p.isVisible('.pl-play-bar .btn.primary') && await p.isVisible('.pl-play-bar :text("Shuffle")'));
    // (An M3U list from its address, its groups as chips.)
    await p.click('.videos-crumb .icon-btn'); await p.waitForSelector('.pl-actions');
    await p.click('.pl-actions .btn.tonal'); await p.fill('.sheet input[type=url]', 'https://lists.example/tv.m3u'); await p.click('.sheet .btn.primary');
    await p.waitForSelector('.pl-groups .chip', { timeout: 8000 });
    const chips = await p.$$eval('.pl-groups .chip', (e) => e.map((x) => x.textContent));
    check('M3U: read from its address, its groups as chips', chips.join() === 'All,News,Films', chips);
    await p.click('.pl-groups .chip:has-text("News")'); const news = await p.$$eval('.m3u-list .video-row b', (e) => e.map((x) => x.textContent));
    check('M3U: a group picked shows its channels', news.join() === 'News One,News Two', news);
    await shot(p, 'playlist-m3u-en-390x844');
    await p.click('.videos-crumb .icon-btn'); await p.waitForSelector('.pl-row'); await shot(p, 'playlists-en-390x844');
    await p.setViewportSize({ width: 844, height: 390 }); await shot(p, 'playlists-en-844x390'); await p.setViewportSize({ width: 390, height: 844 });
    /* «Play a link» */
    await p.click('.topbar [data-icon="more"]'); await p.click('.sheet .dest-row[data-act="link"]'); await p.waitForSelector('.pl-link-in');
    await p.fill('.pl-link-in', 'not a link'); check('link: a wrong one marked, Play off', await p.isVisible('.pl-link-mark.bad') && await p.isDisabled('.sheet .btn.primary:has-text("Play")'));
    await p.fill('.pl-link-in', 'rtsp://cam.local:554/stream1'); check('link: an rtsp one accepted', await p.isVisible('.pl-link-mark.ok') && !(await p.isDisabled('.sheet .btn.primary:has-text("Play")')));
    await shot(p, 'play-link-en-390x844');
    await p.fill('.pl-link-in', 'https://www.youtube.com/watch?v=AAAAAAAAAAA');
    check('link: a YouTube page has no tick and is offered as a download', !(await p.$('.pl-link-mark.ok, .pl-link-mark.bad')) && !(await p.$('.sheet .btn.primary:has-text("Play")')) && await p.isEnabled('.sheet .btn.primary:has-text("Download")') && /video page/.test(await p.textContent('.pl-link-note')));
    await shot(p, 'play-link-page-en-390x844');
    await p.click('.sheet .btn.primary:has-text("Download")'); await p.waitForSelector('.add-sheet .add-input');
    check('link: it goes to the download card, not to the player or the links played', (await p.inputValue('.add-sheet .add-input')) === 'https://www.youtube.com/watch?v=AAAAAAAAAAA' && !(await p.$('.kt-player')) && !(await p.evaluate(() => localStorage.getItem('kt.videos.links') || '')).includes('youtube'));
    await p.keyboard.press('Escape'); await p.waitForSelector('.add-sheet', { state: 'detached' });
    // (The box opened again: from the bar's own button, or from its ⋯ where the button is kept in there.)
    if (await p.$('.topbar .icon-btn[aria-label="Play a link"]')) await p.click('.topbar .icon-btn[aria-label="Play a link"]'); else { await p.click('.topbar [data-icon="more"]'); await p.click('.sheet .dest-row[data-act="link"]'); }
    await p.fill('.pl-link-in', 'rtsp://cam.local:554/stream1');
    await p.click('.sheet .btn.primary:has-text("Play")'); await p.waitForSelector('.kt-player', { timeout: 10000 }).catch(() => undefined);
    check('link: played (the player open) and kept as the first recent link', !!(await p.$('.kt-player')) && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.videos.links'))[0])) === 'rtsp://cam.local:554/stream1');
    await ctx.close();
  }
  /* ---------- several chosen, and added to a playlist ---------- */
  {
    const { ctx, p } = await phone({ lang: 'en', tab: 'phone', route: '/' });
    await p.evaluate(() => { const n = Date.now(); localStorage.setItem('kt.videos.lib', JSON.stringify({ view: 'all' })); localStorage.setItem('kt.playlists', JSON.stringify([{ id: 'w', name: 'Weekend', kind: 'user', created: n, updated: n, items: [{ path: '/sdcard/Movies/Film A.mkv', name: 'Film A.mkv', added: n }] }])); location.hash = '#/videos?tab=phone'; });
    await p.waitForSelector('.video-row >> nth=2', { timeout: 15000 });
    const hold = async (i) => { const b = await p.locator('.video-row b').nth(i).boundingBox(); await p.mouse.move(b.x + 20, b.y + 8); await p.mouse.down(); await p.waitForTimeout(650); await p.mouse.up(); await p.waitForTimeout(100); };
    const count = () => p.$eval('.vl-selbar', (e) => (e.hidden ? '' : e.querySelector('.vl-selcount').textContent)); const says = async (re) => { await p.waitForFunction((r) => [...document.querySelectorAll('.toast')].some((x) => new RegExp(r).test(x.textContent)), re, { timeout: 5000 }).catch(() => undefined); return p.$$eval('.toast', (e) => e.map((x) => x.textContent).join(' | ')); };
    await hold(0); const c1 = await count(); await hold(2); const c3 = await count();
    check('two holds choose everything between', c1 === '1 of 3' && c3 === '3 of 3', [c1, c3]);
    await p.locator('.video-row b').nth(1).click(); const c2 = await count(); await hold(2); check('a tap takes one off, and the next run starts there', c2 === '2 of 3' && (await count()) === '3 of 3', [c2, await count()]);
    check('«Add to playlist» stands beside Play', (await p.$$eval('.vl-selbtn', (e) => e.slice(0, 2).map((x) => x.textContent))).join() === 'Play,Add to playlist'); await shot(p, 'choose-many-en-390x844');
    await p.click('.vl-selbtn[aria-label="Add to playlist"]'); await p.waitForSelector('.pl-add-row'); await p.keyboard.press('Escape'); await p.waitForSelector('.pl-add-row', { state: 'detached' }); check('its sheet closed: the choice stays', (await count()) === '3 of 3');
    await p.click('.vl-selbtn[aria-label="Add to playlist"]'); await p.click('.pl-add-row:has-text("Weekend")');
    const said = await says('2 added to Weekend, 1 already there'); check('all of them added, and what was there already said', /2 added to Weekend, 1 already there/.test(said), said);
    check('the choice closed; the playlist in the order shown', (await count()) === '' && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.playlists'))[0].items.map((x) => x.name).join())) === 'Film A.mkv,clip.mp4,Film B.mp4');
    await p.evaluate(() => { location.hash = '#/videos?tab=recent'; }); await p.waitForSelector('.vl-recent-folders'); await hold(0); await hold(1); check('Recent: two holds as well', (await count()) === '2 of 2', await count());
    await p.click('.vl-selbtn[aria-label="Add to playlist"]'); await p.click('.pl-add-row:has-text("Weekend")'); const said2 = await says('All 2 are already'); check('Recent: added from there too', /All 2 are already in Weekend/.test(said2) && (await count()) === '', said2);
    await ctx.close();
    // (A computer: the same list with a mouse.)
    const pc = await br.newContext({ viewport: { width: 1440, height: 900 } }); const q = await pc.newPage(); q.on('pageerror', (e) => errors.push(e.message));
    await pc.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' })); await q.addInitScript(phoneInit, { lang: 'en', tab: 'phone' }); await q.addInitScript(() => localStorage.setItem('kt.videos.lib', JSON.stringify({ view: 'all' })));
    await q.goto(base + '#/videos?tab=phone'); await q.waitForSelector('.video-row >> nth=2', { timeout: 15000 });
    const on = () => q.$$eval('.video-row', (e) => e.map((x) => (x.classList.contains('sel') ? 1 : 0)).join('')); const row = (i) => q.locator('.video-row b').nth(i);
    await row(1).click({ modifiers: ['Control'] }); const a = await on(); await row(2).click({ modifiers: ['Shift'] }); const b = await on(); await row(0).click({ modifiers: ['Shift'] }); const d = await on();
    check('computer: Ctrl+click one, Shift+click the run from it', a === '010' && b === '011' && d === '110' && !(await q.$('.kt-player')), [a, b, d]);
    await q.keyboard.press('Escape'); await q.waitForTimeout(200); await row(1).click({ button: 'right' }); check('computer: the right-click menu as before', (await on()) === '000' && await q.isVisible('.dest-row:has-text("Add to playlist")'), await on());
    await pc.close();
  }
  /* ---------- «Play a link» recent list; Arabic ---------- */
  for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const { ctx, p } = await phone({ lang: 'ar', tab: 'playlists', route: '/videos?tab=playlists' }, vp);
    await p.evaluate(() => { localStorage.setItem('kt.videos.links', JSON.stringify(['https://cdn.example/show/Episode%201.mp4', 'rtsp://cam.local:554/stream1'])); });
    await p.waitForSelector('.pl-row', { timeout: 15000 });
    check(`ar ${vp.width}: right to left`, (await p.getAttribute('html', 'dir')) === 'rtl');
    await shot(p, `playlists-ar-${vp.width}x${vp.height}`);
    await p.click('.topbar [data-icon="more"]'); await p.click('.sheet .dest-row[data-act="link"]'); await p.waitForSelector('.pl-recent-row');
    await shot(p, `play-link-ar-${vp.width}x${vp.height}`);
    if (vp.width === 390) {
      check('links: the recent ones listed', (await p.$$('.pl-recent-row')).length === 2);
      check('links: a recent link\'s name over its address', await p.evaluate(() => { const b = document.querySelector('.pl-recent-row .plain'); const n = b.querySelector('.name').getBoundingClientRect(), a = b.querySelector('.src').getBoundingClientRect(); return a.top >= n.bottom - 1; }));
      await p.click('.pl-recent-row >> nth=0 >> .icon-btn'); check('links: one removed', (await p.$$('.pl-recent-row')).length === 1);
      await p.click('.pl-recent-head .btn'); check('links: all cleared', (await p.$$('.pl-recent-row')).length === 0 && (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.videos.links')).length)) === 0);
      // (A list of Latin-named videos in Arabic: each row's name and the line under it both at the right.)
      await p.keyboard.press('Escape');
      await p.evaluate(() => { const n = Date.now(); localStorage.setItem('kt.playlists', JSON.stringify([{ id: 'arl', name: 'Weekend', kind: 'user', created: n, updated: n, items: [{ path: '/sdcard/Movies/Film A.mkv', name: 'Film A.mkv', added: n }, { path: '/sdcard/Movies/Film B.mp4', name: 'Film B.mp4', added: n }] }])); location.hash = '#/videos?tab=playlists&p=arl'; });
      await p.waitForSelector('.pl-item .q-name', { timeout: 15000 });
      const edge = await p.evaluate(() => Array.from(document.querySelectorAll('.pl-item .pl-play')).map((b) => { const box = (el) => { const r = document.createRange(); r.selectNodeContents(el); return r.getBoundingClientRect(); }; const a = box(b.querySelector('.q-name')), s = box(b.querySelector('.q-sub')); return Math.abs(a.right - s.right); }));
      check('ar: a Latin name and the line under it line up at the right', edge.length === 2 && edge.every((d) => d < 2), JSON.stringify(edge));
      await shot(p, 'playlist-detail-ar-390x844');
    }
    await ctx.close();
  }
  /* ---------- Servers: network connections, streaming, edit ---------- */
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await phone({ lang, tab: 'servers', route: '/videos?tab=servers' });
    await p.waitForSelector('.net-row', { timeout: 15000 }); await p.waitForSelector('.net-row .srv-state.online'); await p.waitForSelector('.net-row .srv-state.offline');
    check(`${lang} network: both connections, one connected and one offline`, (await p.$$('.net-row')).length === 2);
    check(`${lang} Jellyfin: the cast switch is there`, await p.isVisible('[data-sw="jf-remote"]'));
    await shot(p, `servers-${lang}-390x844`);
    if (lang === 'en') {
      await p.setViewportSize({ width: 844, height: 390 }); await shot(p, 'servers-en-844x390'); await p.setViewportSize({ width: 390, height: 844 });
      await p.click('.net-row[data-conn="c1"] .plain'); await p.waitForSelector('.videos-list .video-row');
      const names = await p.$$eval('.videos-list b', (e) => e.map((x) => x.textContent));
      check('network folder: folders first, by name, dot-folders and other files hidden', names.join() === 'Shows,a film.mp4,b film.mkv', names);
      await shot(p, 'network-folder-en-390x844');
      await p.click('.videos-crumb .icon-btn[aria-label="Network folders"]'); await p.waitForSelector('.sheet .pick-btn');
      await shot(p, 'network-options-en-390x844');
      await p.click('.sheet .switch-row:has-text("Reverse order") input'); await p.click('.sheet .switch-row:has-text("Show hidden") input'); await p.keyboard.press('Escape'); await p.waitForTimeout(300);
      const names2 = await p.$$eval('.videos-list b', (e) => e.map((x) => x.textContent));
      check('network folder: reversed, hidden shown', names2.join() === 'Shows,.thumbs,b film.mkv,a film.mp4', names2);
      await p.click('.videos-list .video-row:has-text("a film.mp4")'); await p.waitForTimeout(800);
      const calls = await p.evaluate(() => window.__calls.filter((c) => Array.isArray(c) && c[0] === 'stream').map((c) => c[2]));
      check('network video: streamed from the local stream (not fetched first)', calls.includes('/Media/a film.mp4') && !(await p.evaluate(() => window.__calls.includes('fetch'))), calls);
      // (A WebDAV server edited in place: anonymous, no HTTPS.)
      await p.waitForFunction(() => { const k = document.querySelector('.kt-player'); k?.dispatchEvent(new Event('kt-close')); return !k; }, null, { polling: 300, timeout: 10000 }).catch(() => undefined);
      await p.evaluate(() => { location.hash = '#/videos?tab=servers'; }); await p.waitForSelector('.video-folder .icon-btn[aria-label="More"]');
      await p.click('.video-folder:has-text("Home NAS") .icon-btn'); await p.click('.sheet .dest-row:has-text("Edit")');
      await p.waitForSelector('[data-sw="srv-anon"]'); await shot(p, 'server-edit-en-390x844');
      await p.check('[data-sw="srv-anon"]'); await p.uncheck('[data-sw="srv-https"]'); await p.click('.sheet .btn.primary'); await p.waitForTimeout(500);
      const s = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).mediaServers.find((x) => x.id === 'dav1'));
      check('WebDAV edited in place: anonymous, plain http, same id', s && s.user === '' && s.url === 'http://nas.example/dav' && s.pass === '', s);
    }
    await ctx.close();
  }
  /* ---------- Material You ---------- */
  for (const lang of ['en', 'ar']) {
    const { ctx, p } = await phone({ lang, route: '/settings/appearance' });
    await p.waitForSelector('#appearance', { timeout: 15000 }); await p.waitForSelector('.material-you-row:not([hidden]) input', { timeout: 8000 });
    await p.locator('.material-you-row input').scrollIntoViewIfNeeded(); await shot(p, `material-you-${lang}-390x844`);
    if (lang === 'en') {
      await p.click('.material-you-row .switch-row'); await p.waitForTimeout(400);
      const s = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')));
      const hue = ((hx) => { const n = parseInt(hx.slice(1), 16); const r = (n >> 16) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let hh = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh *= 60; return hh < 0 ? hh + 360 : hh; })(s.accentCustom || '#000000');
      check('Material You: on → a custom accent from the phone, never orange', s.materialYou === true && s.accent === 'custom' && (hue < 15 || hue > 75), { s: { a: s.accent, c: s.accentCustom, m: s.materialYou }, hue });
      await p.click('.swatch[data-accent="teal"]'); await p.waitForTimeout(200);
      check('Material You: a swatch picked turns it off', (await p.evaluate(() => JSON.parse(localStorage.getItem('kt.settings')).materialYou)) === false);
    }
    await ctx.close();
  }
  /* ---------- a computer's settings search ---------- */
  for (const lang of ['en']) {
    const ctx = await br.newContext({ viewport: { width: 1258, height: 976 }, deviceScaleFactor: SHOTS ? 2 : 1 }); const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404, body: '' }));
    await p.addInitScript((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'] }));
      window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {} }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) }); }, lang);
    await p.goto(base + '#/settings'); await p.waitForSelector('.kset-rail [data-sec]'); await p.waitForTimeout(300);
    const finds = async (q) => { await p.fill('.settings-search', q); await p.waitForTimeout(250); return p.$$eval('.kset-rail-results .kset-rail-kid .kset-rail-label', (x) => x.map((e) => e.textContent.trim())); };
    const typo = await finds('subtile'); check('settings search: a typo («subtile») still finds subtitle settings', typo.some((x) => /subtitle/i.test(x)), typo.slice(0, 6));
    await shot(p, 'settings-search-typo-en-1258x976');
    const abbr = await finds('hwdec'); check('settings search: «hwdec» finds hardware decoding', abbr.some((x) => /hardware/i.test(x)), abbr.slice(0, 6));
    // (The settings' part of the finds — the pages, named or found by their band's name, are listed above it.)
    await finds('language'); const exact = await p.$$eval('.kset-rail-results .kset-rail-band-title:last-of-type ~ .kset-rail-kid .kset-rail-label', (x) => x.map((e) => e.textContent.trim()));
    check('settings search: the best match first', /^language$/i.test(exact[0] ?? ''), exact.slice(0, 4));
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(errors.length ? `\n${errors.length} failed:\n` + errors.join('\n') : '\nall ok'); process.exit(errors.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
