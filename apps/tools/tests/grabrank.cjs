// node tests/grabrank.cjs: the grabber's order (src/downloads/grabRank.ts), no browser, made-up addresses only — the
// page's player, its sharing tags' video and picture and its article's large pictures first; ads, trackers, avatars,
// icons, emoji, sprites and tiny pictures last and put away; equals kept in the page's order; a page of small things only
// still shown whole.
const esbuild = require('esbuild'); const path = require('node:path');
let fails = 0, passes = 0; const ok = (n, c, x) => { if (c) passes++; else { fails++; console.log('FAIL ' + n + (x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); } };
const src = path.join(__dirname, '..', 'src/downloads');
const out = esbuild.buildSync({ entryPoints: [path.join(src, 'grabRank.ts')], bundle: true, write: false, format: 'cjs', platform: 'node' });
const m = {}; new Function('module', 'exports', 'require', out.outputFiles[0].text)(m, m.exports = {}, require); const R = m.exports;

const S = R.grabScore; const L = (href, more = {}) => ({ href, text: '', ...more });
ok('the page\'s player above a plain video link', S(L('https://s.example/v/main.mp4', { kind: 'video', role: 'player' })) > S(L('https://s.example/other.mp4', { kind: 'video' })));
ok('og:video above an article picture', S(L('https://cdn.example/og.mp4', { kind: 'video', role: 'og' })) > S(L('https://s.example/a.jpg', { role: 'article', w: 1200, h: 800 })));
ok('og:image above a plain picture', S(L('https://cdn.example/share.jpg', { kind: 'images', role: 'og' })) > S(L('https://s.example/b.jpg')));
ok('a large article picture above one of unknown size outside it', S(L('https://s.example/big.jpg', { role: 'article', w: 1600, h: 900 })) > S(L('https://s.example/c.jpg')));
const LOW = R.LOW;
for (const [what, l] of [
  ['a tiny picture (40×40)', L('https://s.example/p/photo.jpg', { w: 40, h: 40 })],
  ['a tracking pixel', L('https://s.example/pixel.gif?id=1')],
  ['a 1x1 gif', L('https://s.example/img/1x1.gif')],
  ['an ad server\'s picture', L('https://ad.doubleclick.net/x/banner.jpg')],
  ['an ads folder', L('https://s.example/ads/300x250.png')],
  ['an analytics beacon', L('https://www.google-analytics.com/collect?v=1')],
  ['an avatar', L('https://s.example/users/avatar_123.jpg')],
  ['an emoji', L('https://s.example/static/emoji/1f600.png')],
  ['a sprite', L('https://s.example/css/sprite-main.png')],
  ['a favicon', L('https://s.example/favicon.ico')],
  ['an icon', L('https://s.example/assets/icons/share.png')],
]) ok(`put away: ${what}`, S(l) < LOW, S(l));
for (const [what, l] of [
  ['a photo of unknown size', L('https://s.example/photos/sunset.jpg')],
  ['a zip', L('https://s.example/files/pack.zip')],
  ['a page link', L('https://s.example/about')],
  ['a post\'s quoted photo', L('https://s.example/m/q.jpg', { kind: 'images', from: 'quote' })],
]) ok(`kept: ${what}`, S(l) >= LOW, S(l));
ok('a quoted post\'s item just below the post\'s own', S(L('https://s.example/m/q.jpg', { kind: 'images', from: 'quote' })) < S(L('https://s.example/m/o.jpg', { kind: 'images' })));

const page = [
  L('https://s.example/img/logo.png'), L('https://s.example/p/one.jpg', { role: 'article', w: 1024, h: 768 }), L('https://s.example/pixel.gif'),
  L('https://s.example/p/two.jpg'), L('https://s.example/p/three.jpg'), L('https://cdn.example/share.jpg', { kind: 'images', role: 'og' }), L('https://s.example/u/avatar.png', { w: 48, h: 48 }),
];
const r = R.rankLinks(page); const names = (xs) => xs.map((x) => x.href.split('/').pop());
ok('main content first: og:image, the article picture, then the rest in page order', JSON.stringify(names(r.main)) === JSON.stringify(['share.jpg', 'one.jpg', 'two.jpg', 'three.jpg']), names(r.main));
ok('logo, pixel and avatar put away', JSON.stringify(names(r.rest).sort()) === JSON.stringify(['avatar.png', 'logo.png', 'pixel.gif']), names(r.rest));
ok('nothing lost', r.main.length + r.rest.length === page.length);
const small = [L('https://s.example/icons/a.png'), L('https://s.example/icons/b.png')];
const r2 = R.rankLinks(small); ok('a page of small things only: all shown', r2.main.length === 2 && r2.rest.length === 0);
ok('an empty list', R.rankLinks([]).main.length === 0);

console.log(`${passes} passed, ${fails} failed`); if (fails) process.exit(1); console.log('all passed');
