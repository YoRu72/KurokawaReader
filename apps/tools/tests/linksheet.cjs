// node tests/linksheet.cjs [pc|phone|all] [en|ar|all] [--shots <dir>]: the 🔗 «Add from a link» sheet of Capture, on a
// computer (1280, a centred dialog with a grid) and a phone (412, a bottom sheet with a list), in English and Arabic,
// dark. Made-up posts answered by this test under made-up hostnames (mapped onto the families by the resolvers' hook),
// generated pictures; the desktop bridge faked with a file store in the page. Checked: the main post's media first
// under its heading, the quoted post's next, the replies collapsed under «From replies» with their count and not
// ticked; one item unticked, «Add selected»; pictures land in the Gallery once (adding them again adds nothing); a
// video becomes a Capture episode (its download started); «Send to Downloads»; «Add all»; a failure with its reason
// and «Copy details»; closing the sheet stops its requests; a link read again comes from the cache; no request
// leaves the fake server.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib');
const DIST = path.join(__dirname, '..', 'dist');
const argv = process.argv.slice(2); const SHOTS = argv.includes('--shots') ? argv[argv.indexOf('--shots') + 1] : null;
const PLS = !argv[0] || argv[0] === 'all' ? ['pc', 'phone'] : [argv[0]]; const LANGS = !argv[1] || argv[1] === 'all' || argv[1].startsWith('--') ? ['en', 'ar'] : [argv[1]];
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) { passes++; console.log('ok   ' + n); } else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };

/** A generated picture: a solid PNG of the given colour and size. */
function pngOf(w, h, [r, g, b]) {
  const crc = (buf) => { let c, t = []; for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } let x = 0xffffffff; for (const v of buf) x = t[(x ^ v) & 0xff] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]); const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const COLOURS = { m1: [70, 110, 190], m2: [60, 160, 120], m3: [150, 90, 170], q1: [120, 120, 130], r1: [180, 70, 90], r2: [90, 150, 160], g1: [80, 120, 200], g2: [200, 80, 120], g3: [100, 180, 90], f1: [140, 100, 180] };
const cors = { 'access-control-allow-origin': '*' };
const json = (o, status = 200) => ({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
const pic = (k) => `https://pics.test/${k}.png`;
const imgs = (...ks) => ({ $type: 'app.bsky.embed.images#view', images: ks.map((k) => ({ fullsize: pic(k), thumb: pic(k), aspectRatio: { width: 1200, height: 800 } })) });
const sp = (did, handle, id, text, embed, at = '2026-01-01T00:00:00Z') => ({ uri: `at://${did}/app.bsky.feed.post/${id}`, author: { did, handle }, record: { text, createdAt: at }, embed });
const SKY = { thread: { post: sp('did:a', 'mira.test', 'p1', 'Harbour lights at dusk', { $type: 'app.bsky.embed.recordWithMedia#view', media: imgs('m1', 'm2'), record: { record: { uri: 'at://did:q/app.bsky.feed.post/q1', author: { handle: 'quoted.test', did: 'did:q' }, value: { text: 'the first photo' }, embeds: [imgs('q1')] } } }),
  replies: [{ post: sp('did:b', 'reply-one.test', 'r1', 'lovely', imgs('r1')), replies: [{ post: sp('did:c', 'reply-two.test', 'r2', 'same here', imgs('r2')), replies: [] }] }, { post: sp('did:a', 'mira.test', 'p2', 'and the morning after', imgs('m3'), '2026-01-01T00:01:00Z'), replies: [] }] } };
const FORUM = [{ data: { children: [{ kind: 't3', data: { id: 'abc', title: 'Three panels, in order', author: 'sketcher', permalink: '/r/x/comments/abc/t/', gallery_data: { items: [{ media_id: 'g3' }, { media_id: 'g1' }, { media_id: 'g2' }] }, media_metadata: { g1: { s: { u: pic('g1'), x: 900, y: 600 } }, g2: { s: { u: pic('g2'), x: 900, y: 600 } }, g3: { s: { u: pic('g3'), x: 900, y: 600 } } } } }] } }, { data: { children: [] } }];
const FEDI = { id: '1234567', account: { acct: 'clipper', id: '1' }, content: '<p>A short clip</p>', media_attachments: [{ type: 'video', url: 'https://pics.test/clip.mp4', preview_url: pic('f1'), meta: { original: { width: 1280, height: 720, duration: 9 } } }] };

(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const T = { en: require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '..', 'src/i18n/en.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }), ar: require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '..', 'src/i18n/ar.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' }) };
  const words = (l) => { const m = {}; new Function('module', 'exports', 'require', T[l].outputFiles[0].text)(m, m.exports = {}, require); return Object.values(m.exports).find((v) => v && typeof v === 'object' && v.lkMain) ?? m.exports.default; };
  for (const pl of PLS) for (const lang of LANGS) {
    const W = words(lang); const tag = `${pl} ${lang}`;
    const ctx = await br.newContext(pl === 'pc' ? { viewport: { width: 1280, height: 800 } } : { viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
    const left = []; const asked = []; let slow = null;
    await ctx.route('**/*', async (route) => {
      const u = route.request().url(); if (u.startsWith(base)) return route.continue();
      const url = new URL(u); if (!/\.test$/.test(url.hostname)) { if (!/\/repo\//.test(url.pathname)) left.push(u); return route.abort(); }
      asked.push(u);
      if (url.host === 'pics.test') { const k = url.pathname.replace(/^\/|\.png$/g, ''); if (/\.mp4$/.test(url.pathname)) return route.fulfill({ headers: cors, contentType: 'video/mp4', body: Buffer.alloc(64) }); return route.fulfill({ headers: cors, contentType: 'image/png', body: pngOf(240, 160, COLOURS[k] ?? [128, 128, 128]) }); }
      if (url.host === 'api.sky.test') return route.fulfill(json(SKY));
      if (url.host === 'board.test') return route.fulfill(json(FORUM));
      if (url.host === 'toot.test') { if (/7000001/.test(u)) { slow = u; await new Promise((r) => setTimeout(r, 1500)); return route.fulfill(json({ ...FEDI, id: '7000001' })).catch(() => undefined); } return route.fulfill(json(/context$/.test(url.pathname) ? { descendants: [] } : FEDI)); }
      if (url.host === 'blog.test') return route.fulfill({ headers: cors, contentType: 'text/html', body: '<html><body><p>only words</p></body></html>' });
      return route.fulfill({ status: 404, headers: cors, body: '' });
    });
    await ctx.addInitScript(([lang]) => {
      window.__ktLinkTest = { hosts: { 'sky.test': 'sky', 'board.test': 'forum' }, api: { sky: 'https://api.sky.test', forum: 'https://board.test' } };
      const files = new Map(); window.__files = files; window.__added = []; const tasks = [];
      const b64 = (s) => s; const api = {
        platform: 'desktop', available: true, os: 'linux', list: async () => tasks, onTasks: (fn) => { setTimeout(() => fn(tasks), 30); return () => {}; }, freeSpace: async () => 5e11, ready: async () => ({}),
        add: async (o) => { window.__added.push(o); const name = o.name || (o.source.url.split('/').pop()); const t = { id: 't' + window.__added.length, kind: 'http', name, source: o.source, dir: '/home/u/Downloads', state: 'downloading', done: 0, total: 100, files: [{ index: 0, path: name, size: 100, done: 0 }], addedAt: Date.now(), engine: 'native' }; tasks.push(t); return t; },
        pause: async () => {}, resume: async () => {}, remove: async () => {}, setFiles: async () => {}, setLimits: async () => {}, configure: async () => {}, torrentInfo: async () => null,
        fileUrl: async (p) => (files.has(p) ? `data:image/png;base64,${files.get(p)}` : null),
        ffmpeg: async (o) => { const i = o.args.indexOf('-i'); const src = o.args[i + 1]; const dst = o.args[o.args.length - 1]; if (files.has(src)) files.set(dst, files.get(src)); return { code: 0, log: '' }; },
        ffmpegCancel: async () => {}, ffprobe: async () => ({ format: { duration: '9' }, streams: [{ codec_type: 'video', width: 1280, height: 720 }] }), ffmpegAvailable: async () => ({ ok: true }), onFfmpegProgress: () => () => {},
        writeTemp: async (n) => `/tmp/${n}`, writeBytes: async (o) => { files.set(o.path, b64(o.b64)); return { ok: true, path: o.path }; }, writeTempBytes: async (o) => { const p = `/tmp/${o.sub || ''}/${o.name}`; files.set(p, b64(o.b64)); return p; }, readFile: async () => new ArrayBuffer(0), removeFile: async (p) => { files.delete(p); }, deletePath: async (p) => { files.delete(p); },
        filesMkdir: async (o) => ({ ok: true, path: o.path }), filesRename: async (o) => ({ ok: true, path: o.path }), listDir: async (d) => ({ entries: [...files.keys()].filter((k) => k.startsWith(d + '/') && !k.slice(d.length + 1).includes('/')).map((k) => ({ name: k.slice(d.length + 1) })) }),
        openPath: async () => {}, defaultDir: async () => '/home/u/Pictures', pickDir: async () => '/home/u/Pictures',
      };
      window.kurokawaTools = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : async () => undefined) });
      if (!sessionStorage.getItem('lk-init')) { sessionStorage.setItem('lk-init', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.removeItem('kt.capture.lib'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player', 'files'], uiMode: 'dark', navOrder: ['downloads'], capture: { presets: [], section: { auto: false } } })); }
    }, [lang]);
    const p = await ctx.newPage(); p.setDefaultTimeout(10000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: path.join(SHOTS, `LINK-${name}-${pl === 'pc' ? 'pc1280' : 'phone412'}-${lang}.png`) }); } };
    const open = async (text) => { await p.click('[data-act="cap-link"]'); await p.waitForSelector('.lk-sheet textarea'); await p.fill('.lk-sheet textarea', text); await p.click('[data-act="lk-fetch"]'); };
    const closeSheet = async () => { await p.keyboard.press('Escape'); await p.waitForTimeout(250); };
    await p.goto(base + '#/capture'); await p.waitForSelector('[data-act="cap-link"]');
    ok(`${tag}: the Episodes tab offers «${W.lkAction}»`, (await p.textContent('[data-act="cap-link"]')).includes(W.lkAction));
    // ---- a post with a quoted post and replies, and a short video, read together
    await open('https://sky.test/profile/mira.test/post/p1?utm_source=share\nhttps://toot.test/@clipper/1234567');
    await p.waitForFunction(() => document.querySelectorAll('.lk-post .lk-head').length === 2);
    const sky = await p.$eval('.lk-post', (b) => ({ heads: [...b.querySelectorAll('.lk-gh, .lk-sum')].map((x) => x.textContent.trim()), main: [...b.querySelectorAll('.lk-main .lk-pick')].map((x) => [x.getAttribute('aria-pressed'), x.querySelector('img')?.getAttribute('src')]), quoted: [...b.querySelectorAll('.lk-quoted .lk-pick')].map((x) => x.getAttribute('aria-pressed')), replyOpen: b.querySelector('details.lk-replies')?.open, replies: [...b.querySelectorAll('.lk-replies .lk-pick')].map((x) => x.getAttribute('aria-pressed')) }));
    const repliesHead = W.lkReplies.replace('{n}', lang === 'ar' ? '2' : '2');
    ok(`${tag}: headings in order — this post, quoted post, from replies (count)`, sky.heads.length === 3 && sky.heads[0] === W.lkMain && sky.heads[1] === W.lkQuoted && sky.heads[2] === repliesHead, sky.heads);
    ok(`${tag}: the main post's media first, in order, the author's own thread included, ticked`, sky.main.length === 3 && sky.main.every((x) => x[0] === 'true') && /m1/.test(sky.main[0][1]) && /m2/.test(sky.main[1][1]) && /m3/.test(sky.main[2][1]), sky.main);
    ok(`${tag}: the quoted post's ticked; the replies collapsed and not ticked`, sky.quoted.join() === 'true' && sky.replyOpen === false && sky.replies.join() === 'false,false', sky);
    const vid = await p.$eval('.lk-post:nth-of-type(2)', (b) => ({ kind: b.querySelector('.lk-pick')?.dataset.kind, meta: b.querySelector('.lk-meta')?.textContent }));
    ok(`${tag}: the video listed with its height and length`, vid.kind === 'video' && vid.meta === '720p · 0:09', vid);
    await p.waitForTimeout(300); await shot('sheet');
    // (one picture unticked, one reply ticked by hand: «Add selected» counts them)
    await p.locator('.lk-main .lk-pick').nth(1).click(); await p.click('.lk-replies summary'); await p.locator('.lk-replies .lk-pick').first().click();
    const n = await p.$$eval('.lk-pick[aria-pressed="true"]', (x) => x.length);
    ok(`${tag}: «Add selected» counts the ticked items`, n === 5 && (await p.textContent('[data-act="lk-add"]')).includes('5'), [n, await p.textContent('[data-act="lk-add"]')]);
    await p.click('[data-act="lk-add"]'); await p.waitForSelector('.lk-sheet', { state: 'detached' });
    await p.waitForFunction(() => JSON.parse(localStorage.getItem('kt.capture.lib') || '{"episodes":[]}').episodes.length >= 2);
    let lib = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.capture.lib')));
    const rec = lib.episodes.find((e) => e.post); const pics = rec ? rec.batches.flatMap((b) => b.items) : [];
    ok(`${tag}: the ticked pictures in the Gallery, kept with their post`, pics.length === 4 && pics.every((x) => x.kind === 'pic' && x.from.link === 'https://sky.test/profile/mira.test/post/p1' && x.from.author === '@mira.test'), pics.map((x) => [x.name, x.from]));
    ok(`${tag}: their files written as the site gave them (a safe name)`, (await p.evaluate(() => [...window.__files.keys()].filter((k) => k.startsWith('/home/u/Pictures/Links/')).length)) === 4 && pics.every((x) => /^[^\\/:*?"<>|]+\.png$/.test(x.name)), pics.map((x) => x.name));
    const ep = lib.episodes.find((e) => !e.post);
    ok(`${tag}: the video became an episode of Capture, its download started`, !!ep && ep.state === 'download' && (await p.evaluate(() => window.__added.map((a) => a.source.url))).includes('https://pics.test/clip.mp4'), ep);
    ok(`${tag}: the post's record is not listed as an episode`, (await p.$$eval('.cap-ep', (x) => x.length)) === 1);
    // ---- the same pictures again: once only
    await open('https://sky.test/profile/mira.test/post/p1');
    await p.waitForSelector('.lk-post .lk-head'); const before = asked.filter((u) => /api\.sky\.test/.test(u)).length;
    ok(`${tag}: a link read again comes from the cache (no new request)`, before === 1, before);
    await p.click('[data-act="lk-add"]'); await p.waitForSelector('.lk-sheet', { state: 'detached' });
    lib = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.capture.lib')));
    ok(`${tag}: pictures already in the Gallery are not added twice`, lib.episodes.filter((e) => e.post).flatMap((e) => e.batches.flatMap((b) => b.items)).length === 5, lib.episodes.filter((e) => e.post).flatMap((e) => e.batches.flatMap((b) => b.items)).map((x) => x.name));
    // ---- the Gallery
    await p.click('[data-tab="gallery"]'); await p.waitForSelector('.cap-rtile[data-kind="pic"]');
    ok(`${tag}: the Gallery shows them`, (await p.$$eval('.cap-rtile[data-kind="pic"]', (x) => x.length)) === 5);
    ok(`${tag}: the Gallery offers «${W.lkAction}» and a «${W.lkGalLinks}» filter`, !!(await p.$('[data-act="gal-link"]')) && (await p.textContent('.cap-gal-chips')).includes(W.lkGalLinks));
    await p.waitForTimeout(400); await shot('gallery');
    await p.locator('.cap-rtile[data-kind="pic"]').first().click(); await p.waitForSelector('.cap-viewer');
    const named = await p.waitForFunction(() => (document.querySelector('.cap-view-details')?.textContent ?? '').includes('sky.test/profile/mira.test/post/p1'), null, { timeout: 5000 }).then(() => true, () => false);
    ok(`${tag}: a picture's details name its post`, named, await p.textContent('.cap-view-details'));
    await p.keyboard.press('Escape'); await p.waitForTimeout(200); await p.evaluate(() => document.querySelectorAll('.cap-viewer').forEach((x) => x.remove()));
    // ---- a multi-picture post, «Add all», then «Send to Downloads»
    await p.click('[data-act="gal-link"]'); await p.waitForSelector('.lk-sheet textarea'); await p.fill('.lk-sheet textarea', 'https://board.test/r/x/comments/abc/t/'); await p.click('[data-act="lk-fetch"]');
    await p.waitForSelector('.lk-post .lk-head'); await p.waitForTimeout(300);
    const order = await p.$$eval('.lk-main .lk-pick img', (x) => x.map((i) => i.getAttribute('src').replace(/^.*\/|\.png$/g, '')));
    ok(`${tag}: a gallery post keeps its order`, order.join() === 'g3,g1,g2', order);
    await shot('multi');
    const dlBefore = await p.evaluate(() => window.__added.length);
    await p.click('[data-act="lk-dl"]'); await p.waitForSelector('.lk-sheet', { state: 'detached' });
    const sent = await p.evaluate((b) => window.__added.slice(b).map((a) => a.source.url), dlBefore);
    ok(`${tag}: «${W.lkSendDl}» adds the ticked ones as downloads, not to the Gallery`, sent.length === 3 && sent[0] === 'https://pics.test/g3.png', sent);
    await p.click('[data-tab="gallery"]').catch(() => undefined);
    await p.click('[data-act="gal-link"]'); await p.waitForSelector('.lk-sheet textarea'); await p.fill('.lk-sheet textarea', 'https://board.test/r/x/comments/abc/t/'); await p.click('[data-act="lk-fetch"]'); await p.waitForSelector('.lk-post .lk-head');
    await p.locator('.lk-main .lk-pick').first().click(); await p.click('[data-act="lk-all"]'); await p.waitForSelector('.lk-sheet', { state: 'detached' });
    lib = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.capture.lib')));
    ok(`${tag}: «${W.lkAddAll}» adds every item, ticked or not`, lib.episodes.filter((e) => e.post).flatMap((e) => e.batches.flatMap((b) => b.items)).length === 8);
    // ---- a failure: its reason and «Copy details»
    await p.click('[data-act="gal-link"]'); await p.waitForSelector('.lk-sheet textarea'); await p.fill('.lk-sheet textarea', 'https://blog.test/notes/1'); await p.click('[data-act="lk-fetch"]');
    await p.waitForSelector('.lk-fail'); const failText = await p.textContent('.lk-fail b');
    ok(`${tag}: a post with nothing to save says so in plain words, with «${W.lkCopyDetails}»`, failText === W.lkFailEmpty && !!(await p.$('.lk-copy')), failText);
    await shot('fail'); await closeSheet();
    // ---- closing stops what it started
    await p.click('[data-act="gal-link"]'); await p.waitForSelector('.lk-sheet textarea'); await p.fill('.lk-sheet textarea', 'https://toot.test/@clipper/7000001'); await p.click('[data-act="lk-fetch"]');
    await p.waitForTimeout(300); await closeSheet(); await p.waitForTimeout(2200);
    ok(`${tag}: closing the sheet stops its requests (the post's replies never asked)`, !!slow && !asked.some((u) => /7000001\/context/.test(u)) && !(await p.$('.lk-sheet')), asked.filter((u) => /7000001/.test(u)));
    // (The app's own add-on catalogue, asked at the start, is refused here too; nothing else was asked outside.)
    ok(`${tag}: no request left the fake server`, left.length === 0, left);
    ok(`${tag}: no page errors`, errs.length === 0, errs);
    await ctx.close();
  }
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); console.log(fails ? 'FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
