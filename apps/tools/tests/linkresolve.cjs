// node tests/linkresolve.cjs: reading a pasted link into its post (src/links/*). Pure first, in node: links normalised
// (tracking dropped, phone and mirror hosts, embedded players, share links), several links split, media grouped by
// role (main, quoted, reply) in a stable order, replies never ticked at first. Then each resolver family in a browser
// against made-up pages and JSON answered by this test under made-up hostnames (mapped onto the families through the
// resolvers' test hook): roles main/quoted/reply, a link to one reply, an author's thread, a gallery's order, the
// generic page (comments after the article, small pictures left out, a protected stream said so), every failure with
// its reason, the cache, one request at a time per host with a pause, cancel — and no request leaving the fake server.
const esbuild = require('esbuild'); const path = require('node:path'); const http = require('node:http');
const { chromium } = require('playwright');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) { passes++; console.log('ok   ' + n); } else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); } };
const SRC = path.join(__dirname, '..', 'src/links');
const bundle = (format) => esbuild.buildSync({ stdin: { contents: ['resolve', 'normalize', 'order', 'types'].map((m) => `export * from ${JSON.stringify(path.join(SRC, m))};`).join('\n'), resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format, globalName: format === 'iife' ? 'LK' : undefined, platform: 'browser', logLevel: 'silent' }).outputFiles[0].text;

/* ---------- pure ---------- */
const pure = esbuild.buildSync({ stdin: { contents: ['normalize', 'order'].map((m) => `export * from ${JSON.stringify(path.join(SRC, m))};`).join('\n'), resolveDir: SRC, loader: 'ts' }, bundle: true, write: false, format: 'cjs', platform: 'node' }).outputFiles[0].text;
const m = {}; new Function('module', 'exports', 'require', pure)(m, m.exports = {}, require); const N = m.exports;
const nl = N.normalizeLink;
ok('tracking parameters dropped, the rest kept', nl('https://example.test/a?id=5&utm_source=x&fbclid=1&si=abc&gclid=2') === 'https://example.test/a?id=5', nl('https://example.test/a?id=5&utm_source=x&fbclid=1&si=abc&gclid=2'));
ok('a link without a scheme read as https', nl('example.test/post/1') === 'https://example.test/post/1');
ok('a phone host read as the site\'s own', nl('https://m.facebook.com/x/videos/1?ref=share') === 'https://www.facebook.com/x/videos/1');
ok('the old microblog host read as the current one', nl('https://twitter.com/a/status/12345?s=20') === 'https://x.com/a/status/12345', nl('https://twitter.com/a/status/12345?s=20'));
ok('an embedded video player read as its page (start kept)', nl('https://www.youtube-nocookie.com/embed/abcDEF12345?start=30&rel=0') === 'https://www.youtube.com/watch?v=abcDEF12345&t=30', nl('https://www.youtube-nocookie.com/embed/abcDEF12345?start=30&rel=0'));
ok('a short video address read as its page', nl('https://youtu.be/abcDEF12345?si=zz&t=9') === 'https://www.youtube.com/watch?v=abcDEF12345&t=9', nl('https://youtu.be/abcDEF12345?si=zz&t=9'));
ok('a short-video page keeps only what it needs', nl('https://www.youtube.com/shorts/abcDEF12345?feature=share') === 'https://www.youtube.com/watch?v=abcDEF12345');
ok('another player read as its page', nl('https://player.vimeo.com/video/76979871?h=1&badge=0') === 'https://vimeo.com/76979871');
ok('a forum\'s other hosts read as its own', nl('https://old.reddit.com/r/x/comments/abc/t/?utm_medium=y') === 'https://www.reddit.com/r/x/comments/abc/t/');
ok('not a web address: null', nl('ftp://x.test/a') === null && nl('hello there') === null && nl('') === null);
ok('share links are followed, plain links are not', N.isShareLink('https://t.co/abc') && N.isShareLink('https://vm.tiktok.com/ZM123/') && N.isShareLink('https://www.reddit.com/r/pics/s/AbC123') && !N.isShareLink('https://youtu.be/abcDEF12345') && !N.isShareLink('https://example.test/a'));
ok('several links: one a line, normalised, each once', JSON.stringify(N.splitLinks('https://a.test/1?utm_source=z\n\n https://b.test/2  https://a.test/1\nnot-a-link')) === JSON.stringify(['https://a.test/1', 'https://b.test/2']), N.splitLinks('https://a.test/1?utm_source=z\n\n https://b.test/2  https://a.test/1\nnot-a-link'));
const mix = [{ href: 'r1', role: 'reply' }, { href: 'm1', role: 'main' }, { href: 'q1', role: 'quoted' }, { href: 'm2', role: 'main' }, { href: 'r2', role: 'reply' }, { href: 'm1', role: 'reply' }];
ok('order: main, quoted, replies — each stable, a file once', N.orderByRole(mix).map((x) => x.href).join() === 'm1,m2,q1,r1,r2', N.orderByRole(mix).map((x) => x.href));
ok('groups by role', JSON.stringify(Object.values(N.groupByRole(mix)).map((g) => g.length)) === '[2,1,2]');
ok('replies never ticked at first', !N.preselected({ role: 'reply' }) && N.preselected({ role: 'main' }) && N.preselected({ role: 'quoted' }));

/* ---------- families, in a browser, against made-up answers ---------- */
const cors = { 'access-control-allow-origin': '*', 'access-control-expose-headers': '*' };
const json = (o, status = 200) => ({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(o) });
const html = (s, status = 200) => ({ status, headers: cors, contentType: 'text/html; charset=utf-8', body: s });
const img = (u) => `https://pics.test/${u}.jpg`;
// (The open network's thread: the post (two pictures) quoting another (one), the author's own reply continuing it, a
// reply by someone else and a reply to that reply.)
const skyPost = (did, handle, id, text, imgs, extra = {}) => ({ uri: `at://${did}/app.bsky.feed.post/${id}`, author: { did, handle }, record: { text, createdAt: extra.at ?? '2026-01-01T00:00:00Z' }, embed: imgs.length ? { $type: 'app.bsky.embed.images#view', images: imgs.map((x) => ({ fullsize: img(x), thumb: img(x + '-s'), aspectRatio: { width: 1200, height: 800 } })) } : undefined, ...extra.post });
const SKY = { thread: { post: { ...skyPost('did:a', 'alice.test', 'p1', 'main post', ['m1', 'm2']), embed: { $type: 'app.bsky.embed.recordWithMedia#view', media: { $type: 'app.bsky.embed.images#view', images: [{ fullsize: img('m1'), thumb: img('m1-s') }, { fullsize: img('m2'), thumb: img('m2-s') }] }, record: { record: { uri: 'at://did:q/app.bsky.feed.post/q1', author: { handle: 'quoted.test', did: 'did:q' }, value: { text: 'quoted words' }, embeds: [{ $type: 'app.bsky.embed.images#view', images: [{ fullsize: img('q1'), thumb: img('q1-s') }] }] } } } },
  replies: [
    { post: skyPost('did:b', 'bob.test', 'r1', 'nice', ['r1']), replies: [{ post: skyPost('did:c', 'cat.test', 'r2', 'agreed', ['r2']), replies: [] }] },
    { post: skyPost('did:a', 'alice.test', 'p2', 'part two', ['m3'], { at: '2026-01-01T00:01:00Z' }), replies: [] },
  ] } };
const SKY_REPLY = { thread: { post: skyPost('did:b', 'bob.test', 'r1', 'nice', ['r1']), replies: [{ post: skyPost('did:c', 'cat.test', 'r2', 'agreed', ['r2']), replies: [] }] } };
const FX = { code: 200, tweet: { id: '1110000000000000001', text: 'two pictures', author: { screen_name: 'someone' }, media: { all: [{ type: 'photo', url: 'https://pics.test/media/A1.jpg', width: 2000, height: 1000 }, { type: 'photo', url: 'https://pics.test/media/A2.jpg', width: 900, height: 900 }] }, quote: { id: '1110000000000000002', text: 'the quoted one', author: { screen_name: 'other' }, media: { all: [{ type: 'photo', url: 'https://pics.test/media/Q1.jpg' }] } } } };
const galleryPost = { id: 'abc', title: 'three in order', author: 'poster', permalink: '/r/x/comments/abc/three/', gallery_data: { items: [{ media_id: 'g3' }, { media_id: 'g1' }, { media_id: 'g2' }] }, media_metadata: { g1: { s: { u: img('g1'), x: 800, y: 600 } }, g2: { s: { u: img('g2') } }, g3: { s: { u: img('g3') } } } };
const comment = (id, author, extra) => ({ kind: 't1', data: { id, author, permalink: `/r/x/comments/abc/three/${id}/`, body: '', ...extra } });
const FORUM = [{ data: { children: [{ kind: 't3', data: galleryPost }] } }, { data: { children: [
  comment('c1', 'commenter', { body: 'look', media_metadata: { cm1: { e: 'Image', s: { u: img('cm1') } } }, replies: { kind: 'Listing', data: { children: [comment('c2', 'another', { body: 'mine: https://pics.test/cm2.png' })] } } }),
  comment('c3', 'quiet', { body: 'no pictures here' }) ] } }];
const FEDI = { id: '1234567', account: { acct: 'alice', id: '1' }, content: '<p>Hello &amp; welcome</p>', media_attachments: [{ type: 'image', url: img('f1'), preview_url: img('f1-s'), meta: { original: { width: 1600, height: 900 } } }, { type: 'gifv', url: 'https://pics.test/f2.mp4' }] };
const FEDI_CTX = { descendants: [
  { id: '2000001', in_reply_to_id: '1234567', account: { acct: 'alice', id: '1' }, content: 'continued', media_attachments: [{ type: 'image', url: img('f3') }] },
  { id: '2000002', in_reply_to_id: '1234567', account: { acct: 'bob@else.test', id: '2' }, content: 'reply', media_attachments: [{ type: 'image', url: img('f4') }] },
  { id: '2000003', in_reply_to_id: '2000001', account: { acct: 'alice', id: '1' }, content: 'and more', media_attachments: [{ type: 'video', url: 'https://pics.test/f5.mp4', meta: { original: { duration: 12.5 } } }] }] };
const PAGE = `<!doctype html><html><head><title>A page</title><meta property="og:title" content="An article"><meta property="og:image" content="https://pics.test/og.jpg"><meta name="author" content="Writer"></head><body>
<header><img src="/logo.png" width="120" height="40"></header>
<main><article><h1>An article</h1><img src="https://pics.test/a1.jpg" width="1200" height="800"><p>words</p><img src="https://pics.test/tiny.jpg" width="40" height="40"><video src="https://pics.test/clip.mp4" poster="https://pics.test/poster.jpg"></video><picture><source srcset="https://pics.test/a2-small.jpg 400w, https://pics.test/a2-big.jpg 1600w"><img src="https://pics.test/a2-small.jpg"></picture></article>
<section id="comments"><div class="comment"><img src="https://pics.test/avatar.png" width="48" height="48"><img src="https://pics.test/c1.jpg" width="640" height="480"></div></section></main></body></html>`;
const CHAN = `<div class="tgme_widget_message_text js-message_text">a channel post</div><a class="tgme_widget_message_photo_wrap blured" style="width:100px;background-image:url('https://pics.test/t1.jpg')"></a><a class="tgme_widget_message_photo_wrap" style="background-image:url('https://pics.test/t2.jpg')"></a>`;

(async () => {
  const web = http.createServer((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>t</title>'); }).listen(0); const base = `http://127.0.0.1:${web.address().port}/`;
  const br = await chromium.launch(); const p = await br.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const left = []; const asked = []; const FAKE = /^https:\/\/([a-z0-9.-]+\.)?(chirp|sky|board|vid|chan|share|toot|blog|pics|down)\.test\//;
  await p.route('**/*', async (route) => {
    const u = route.request().url(); if (u.startsWith(base)) return route.continue();
    if (!FAKE.test(u)) { left.push(u); return route.abort(); }
    asked.push({ u, at: Date.now() }); const url = new URL(u);
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { ...cors, 'access-control-allow-headers': '*' } });
    if (url.host === 'api.chirp.test') return route.fulfill(/9999/.test(u) ? json({ code: 404, message: 'not found' }, 404) : json(FX));
    if (url.host === 'api2.chirp.test') return route.fulfill(json({ error: 'not found' }, 404));
    if (url.host === 'api.sky.test') { const uri = url.searchParams.get('uri') ?? ''; if (/locked/.test(uri)) return route.fulfill(json({ error: 'AuthRequired' }, 401)); return route.fulfill(json(/\/r1$/.test(uri) ? SKY_REPLY : SKY)); }
    if (url.host === 'board.test') { if (/blocked/.test(u)) return route.fulfill(json({}, 403)); if (/busy/.test(u)) return route.fulfill(json({}, 429)); return route.fulfill(json(FORUM)); }
    if (url.host === 'toot.test') return route.fulfill(json(/context$/.test(url.pathname) ? FEDI_CTX : FEDI));
    if (url.host === 'vid.test' && url.pathname === '/oembed') return route.fulfill(json({ type: 'video', title: 'A made-up video', author_name: 'Channel', thumbnail_url: 'https://pics.test/v.jpg' }));
    if (url.host === 'chan.test') return route.fulfill(html(CHAN));
    // (A share page that names its post: the browser's fetch under the test cannot follow a faked cross-site redirect.)
    if (url.host === 'share.test') return route.fulfill(html('<html><head><link rel="canonical" href="https://sky.test/profile/alice.test/post/p1?utm_source=share"></head></html>'));
    if (url.host === 'blog.test') { if (url.pathname === '/drm') return route.fulfill(html('<html><body><video id="v"></video><script>player.setup({ drm: { widevine: { url: "https://lic.example/x" } }, src: "https://cdn.example/a.mpd" })</script></body></html>')); if (url.pathname === '/empty') return route.fulfill(html('<html><body><p>just words</p></body></html>')); if (url.pathname === '/gone') return route.fulfill(html('gone', 404)); return route.fulfill(html(PAGE)); }
    if (url.host === 'sky.test') return route.fulfill(html('<html><body>a post page</body></html>'));
    if (url.host === 'down.test') return route.abort('connectionrefused');
    return route.fulfill({ status: 404, headers: cors, body: '' });
  });
  await p.goto(base);
  await p.addScriptTag({ content: `window.__ktLinkTest = { hosts: { 'chirp.test': 'micro', 'sky.test': 'sky', 'board.test': 'forum', 'vid.test': 'video', 'chan.test': 'channel', 'share.test': 'share', 'down.test': 'page' }, api: { micro: 'https://api.chirp.test', micro2: 'https://api2.chirp.test', sky: 'https://api.sky.test', forum: 'https://board.test', video: 'https://vid.test', channel: 'https://chan.test' } };\n${bundle('iife')}` });
  const R = (link) => p.evaluate(async (l) => { try { const x = await LK.resolveLink(l); return { post: { ...x, media: x.media.map((m) => ({ href: m.href, role: m.role, kind: m.kind, name: m.name, viaVideo: !!m.viaVideo, width: m.width, duration: m.duration })) } }; } catch (e) { return { error: e.kind ?? String(e), detail: e.detail }; } }, link);
  const roles = (r) => (r.post?.media ?? []).map((m) => `${m.role}:${m.href.replace(/^https:\/\/pics\.test\/(media\/)?/, '').replace(/\.(jpg|png|mp4)$/, '')}`).join(' ');

  let r = await R('https://chirp.test/someone/status/1110000000000000001?s=20&utm_source=x');
  ok('microblog: the post\'s pictures (original size) then the quoted post\'s', roles(r) === 'main:A1?name=orig main:A2?name=orig quoted:Q1?name=orig' || roles(r) === 'main:A1 main:A2 quoted:Q1', roles(r));
  ok('microblog: author and names after the post', r.post?.author === '@someone' && r.post.media[0].name === 'someone-1110000000000000001-1.jpg', r.post && [r.post.author, r.post.media[0].name]);
  r = await R('https://sky.test/profile/alice.test/post/p1');
  ok('open network: main pictures, the author\'s own thread as main, then quoted, then replies (nested too)', roles(r) === 'main:m1 main:m2 main:m3 quoted:q1 reply:r1 reply:r2', roles(r));
  r = await R('https://sky.test/profile/bob.test/post/r1');
  ok('a link to one reply: that reply is the main post', roles(r) === 'main:r1 reply:r2', roles(r));
  r = await R('https://board.test/r/x/comments/abc/three/');
  ok('forum: the gallery in its own order, comments\' pictures as replies', roles(r) === 'main:g3 main:g1 main:g2 reply:cm1 reply:cm2', roles(r));
  ok('forum: a picture\'s size kept', r.post?.media[1].width === 800, r.post?.media[1]);
  r = await R('https://board.test/r/x/comments/abc/three/c1/');
  ok('forum: a link to one comment makes it main; the post above it quoted; its answers replies', roles(r) === 'main:cm1 quoted:g3 quoted:g1 quoted:g2 reply:cm2', roles(r));
  r = await R('https://toot.test/@alice/1234567');
  ok('federated: found by its address shape; the author\'s chain main in order; others replies', roles(r) === 'main:f1 main:f2 main:f3 main:f5 reply:f4', roles(r));
  ok('federated: an animated picture and a video kept apart, text without markup', r.post?.media[1].kind === 'gif' && r.post.media[3].kind === 'video' && r.post.media[3].duration === 12.5 && r.post.text === 'Hello & welcome', r.post && [r.post.media.map((m) => m.kind), r.post.text]);
  r = await R('https://vid.test/watch?v=abc&feature=share');
  ok('video site: the site\'s public answer names it; the video marked for the Video add-on (not installed here)', r.post?.text === 'A made-up video' && r.post.author === 'Channel' && r.post.media.length === 1 && r.post.media[0].viaVideo && r.post.needsAddon === true, r);
  r = await R('https://chan.test/somechan/55');
  ok('public channel: its pictures in order, all main', roles(r) === 'main:t1 main:t2', roles(r));
  r = await R('https://share.test/xyz');
  ok('a share link followed once to the post it names', r.post?.link === 'https://sky.test/profile/alice.test/post/p1' && r.post.media.length === 6, r);
  r = await R('https://blog.test/article?utm_campaign=z');
  ok('any page: the article\'s pictures and player first (the largest of a set), the comments\' after, icons and small ones out', roles(r) === 'main:og main:a1 main:clip main:a2-big reply:c1' || roles(r) === 'main:a1 main:clip main:a2-big reply:c1', roles(r));
  ok('any page: its author and title', r.post?.author === 'Writer' && r.post.text === 'An article', r.post && [r.post.author, r.post.text]);
  // failures
  const fail = async (l) => (await R(l)).error;
  ok('a post behind a sign-in (401): «needs a sign-in»', (await fail('https://sky.test/profile/x.test/post/locked')) === 'signin');
  ok('a refusal (403): stopped, «refused»', (await fail('https://board.test/r/x/comments/blocked/t/')) === 'refused');
  ok('too many requests (429): stopped, «refused»', (await fail('https://board.test/r/x/comments/busy/t/')) === 'refused');
  ok('a page with nothing to save: «nothing to download»', (await fail('https://blog.test/empty')) === 'empty');
  ok('a protected stream: said so, never fetched', (await fail('https://blog.test/drm')) === 'drm' && !left.some((u) => /lic\.example|cdn\.example/.test(u)));
  ok('a page gone: «gone or private»', (await fail('https://blog.test/gone')) === 'notFound');
  ok('a site that cannot be reached', (await fail('https://down.test/x')) === 'network');
  ok('not a link: «not supported»', (await fail('just some words')) === 'unsupported');
  ok('microblog post not there: «gone or private»', (await fail('https://chirp.test/a/status/9999999999999')) === 'notFound');
  // cache, pacing, cancel
  let before = asked.length; r = await R('https://sky.test/profile/alice.test/post/p1');
  ok('a post read again within minutes: from the cache, no request', asked.length === before && r.post?.media.length === 6, asked.length - before);
  before = asked.length;
  await p.evaluate(async () => { const c = new LK.Canceller(); window.__done = []; await LK.resolveMany(['https://board.test/r/x/comments/p1/a/', 'https://board.test/r/x/comments/p2/b/', 'https://board.test/r/x/comments/p3/c/'], c, (l, x) => window.__done.push([l, !!x.post])); });
  const times = asked.slice(before).filter((x) => /board\.test/.test(x.u)).map((x) => x.at);
  ok('three links to one host: all read, one request at a time with a pause between', times.length === 3 && times[1] - times[0] >= 350 && times[2] - times[1] >= 350 && (await p.evaluate(() => window.__done.length)) === 3, times.map((x) => x - times[0]));
  const cancelled = await p.evaluate(async () => { const c = new LK.Canceller(); const done = []; const run = LK.resolveMany(['https://toot.test/@alice/7000001', 'https://toot.test/@alice/7000002'], c, (l) => done.push(l)); c.cancel(); await run; return done.length; });
  ok('closing stops everything it started: nothing reported after cancel', cancelled === 0, cancelled);
  ok('no request left the fake server', left.length === 0, left);
  ok('no page errors', errs.length === 0, errs);
  await br.close(); web.close();
  console.log(`${passes} passed, ${fails} failed`); console.log(fails ? 'FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
