// A card's artwork (src/ui/artChain.ts), in node with made-up links:
//   · its size: TMDB's width ladder and metahub's «small» chosen for the card's width at the screen's density; other
//     sites' links left as they are;
//   · a picture server that fails three times in a row is skipped for ten minutes; a loaded picture clears its count;
//   · the candidates: in order, sized, each once, none of a server that is down;
//   · chainImg (with a tiny stand-in for the page): a failure tries the next link; none left → removed and `failed`.
const path = require('node:path'); const esb = require('esbuild');
const SRC = path.join(__dirname, '..', 'src');
let fails = 0, passes = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 400)); if (c) passes++; else fails++; };
const load = async (f) => { const out = await esb.build({ entryPoints: [path.join(SRC, f)], bundle: true, write: false, format: 'cjs', platform: 'node', logLevel: 'silent' }); const mod = { exports: {} }; new Function('module', 'exports', 'require', out.outputFiles[0].text)(mod, mod.exports, require); return mod.exports; };

// (The page, as far as chainImg reaches into it: an element with a class, attributes, a data set, remove(); a window.)
class El { constructor(tag) { this.tag = tag; this.dataset = {}; this.style = {}; this.removed = false; this.className = ''; } remove() { this.removed = true; } getBoundingClientRect() { return { width: 150 }; } }
globalThis.document = { createElement: (t) => new El(t), body: { append() {} } };
globalThis.window = { innerWidth: 1258, addEventListener() {} };

(async () => {
  const C = await load('ui/artChain.ts');
  const T = 'https://image.tmdb.org/t/p/original/abc.jpg'; const M = 'https://images.metahub.space/background/medium/tt0000001/img';
  ok('TMDB: the smallest width on the ladder that fills the card', C.artAtWidth(T, 150, 1) === 'https://image.tmdb.org/t/p/w154/abc.jpg' && C.artAtWidth(T, 150, 2) === 'https://image.tmdb.org/t/p/w300/abc.jpg' && C.artAtWidth(T, 2000, 1) === 'https://image.tmdb.org/t/p/w1280/abc.jpg');
  ok('metahub: «small» for a card up to 480 device pixels, its own size past it', C.artAtWidth(M, 180, 2) === M.replace('/medium/', '/small/') && C.artAtWidth(M, 400, 2) === M);
  ok('another site\'s link as it is; no width, no change', C.artAtWidth('https://img.example/a.png', 100, 1) === 'https://img.example/a.png' && C.artAtWidth(T, 0, 1) === T);

  const now = 1_000_000;
  C.resetArtHosts();
  C.noteArtFailure('https://slow.example/1.png', now); C.noteArtFailure('https://slow.example/2.png', now);
  ok('two failures: the server still asked', !C.isArtHostDown('https://slow.example/3.png', now));
  C.noteArtSuccess('https://slow.example/4.png'); C.noteArtFailure('https://slow.example/5.png', now); C.noteArtFailure('https://slow.example/6.png', now);
  ok('a loaded picture clears the count', !C.isArtHostDown('https://slow.example/7.png', now) && C.artHostReport(now)['slow.example'].fails === 2);
  C.noteArtFailure('https://slow.example/8.png', now);
  ok('three in a row: down, its pictures skipped', C.isArtHostDown('https://slow.example/9.png', now) && C.artHostReport(now)['slow.example'].down);
  ok('… for ten minutes, then asked again', C.isArtHostDown('https://slow.example/9.png', now + 9 * 60_000) && !C.isArtHostDown('https://slow.example/9.png', now + 10 * 60_000 + 1));
  ok('another server untouched; a link with no server (blob:, data:) never counted', !C.isArtHostDown('https://img.example/x.png', now) && (C.noteArtFailure('blob:abc', now), !C.isArtHostDown('blob:abc', now)));

  C.resetArtHosts(); for (let i = 0; i < 3; i++) C.noteArtFailure('https://down.example/x', Date.now());
  const list = C.artCandidates(['https://down.example/bg.png', undefined, T, T, 'https://img.example/p.png'], 150, 1);
  ok('candidates: in order, sized, each once, none of a server that is down', list.join() === ['https://image.tmdb.org/t/p/w154/abc.jpg', 'https://img.example/p.png'].join(), list);

  C.resetArtHosts(); let failed = 0;
  const img = C.chainImg(['https://a.example/bg.png', 'https://b.example/p.png'], 'poster', { class: 'x' }, () => failed++);
  ok('chainImg: the first link asked, lazily', img && img.src === 'https://a.example/bg.png' && img.loading === 'lazy' && img.className === 'x');
  img.onerror(); ok('… it fails: the next link asked (and the failure counted)', img.src === 'https://b.example/p.png' && C.artHostReport()['a.example'].fails === 1 && !img.removed);
  img.onload({ target: img }); ok('… it loads: its server\'s count cleared, which one noted', img.dataset.pick === '1');
  for (let i = 0; i < 3; i++) C.noteArtFailure('https://f.example/z', Date.now());
  const img4 = C.chainImg(['https://f.example/bg.png', 'https://g.example/p.png'], 'landscape', {}); img4.onload({ target: img4 });
  ok('… the first server down: the second picture asked first, still noted as the second of the list', img4.src === 'https://g.example/p.png' && img4.dataset.pick === '1');
  const img2 = C.chainImg(['https://c.example/a.png'], 'wide', {}, () => failed++); img2.onerror();
  ok('none left: the picture removed and `failed` called', img2.removed && failed === 1);
  const img3 = C.chainImg(['https://d.example/a.png'], 'hero', { defer: true });
  ok('defer: the link waits in data-src', img3.dataset.src === 'https://d.example/a.png' && !img3.src);
  for (let i = 0; i < 3; i++) C.noteArtFailure('https://e.example/z', Date.now());
  const none = C.chainImg(['https://e.example/a.png'], 'poster', {}, () => failed++); await new Promise((r) => setTimeout(r, 0));
  ok('every link of a down server: no picture, and `failed` told a moment later', none === null && failed === 2);
  ok('no link at all: no picture, nothing told', C.chainImg([undefined], 'poster', {}, () => failed++) === null && (await new Promise((r) => setTimeout(r, 0)), failed === 2));

  console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
