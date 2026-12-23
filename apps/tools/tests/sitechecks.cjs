// What a site's answer is: a check of any kind, a refusal, a country shut out, a pause, or nothing at all. The table
// (core/kt-manga/source-api/src/main/resources/site-checks.json) read by src/siteChecks.ts, over made-up answers that the
// engine's own tests (ChecksTest.kt) are held to as well: tests/data/site-answers.json. No site is asked anything.
// usage: node tests/sitechecks.cjs
const path = require('node:path'); const fs = require('node:fs'); const esb = require('esbuild'); const ROOT = path.join(__dirname, '..');
let fails = 0; const ok = (what, c, x) => { console.log(c ? 'ok  ' : 'FAIL', what, c ? '' : JSON.stringify(x ?? '').slice(0, 600)); if (!c) fails++; };
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
/** A page as long as an ordinary one: `pad` stands for its text and links, so that the file stays small. */
const whole = (a) => (a.pad ? a.body.replace('</body>', `<p>${'word '.repeat(a.pad.text / 5)}</p>${'<a href="/x">x</a>'.repeat(a.pad.links)}</body>`) : a.body);

(async () => {
  process.exitCode = 1;
  const out = await esb.build({ entryPoints: [path.join(ROOT, 'src/siteChecks.ts')], bundle: true, write: false, format: 'esm', platform: 'neutral', logLevel: 'error' });
  const M = await import('data:text/javascript;base64,' + Buffer.from(out.outputFiles[0].text).toString('base64'));
  const answers = JSON.parse(read('tests/data/site-answers.json')); const met = new Set();
  for (const a of answers) {
    const v = M.judge({ status: a.status, headers: a.headers, body: whole(a), asked: a.asked }); const got = [v.family, v.kind, v.who, v.asks].filter(Boolean).join(' ');
    if (v.family === 'check') met.add(v.asks); ok(a.name, got === a.want, { got, want: a.want });
  }
  // The table itself: every kind that a rule names is there, says who passes it and what it asks for; words are lower case.
  const T = JSON.parse(read('core/kt-manga/source-api/src/main/resources/site-checks.json')); const kinds = Object.keys(T.kinds);
  const lost = [...T.headers, ...T.pages, ...T.data, ...T.widgets].filter((r) => !r.family && !kinds.includes(r.kind)).map((r) => r.kind); ok('no rule names a kind that is not there', !lost.length, lost);
  const ASKS = ['browser', 'work', 'tap', 'tick', 'pictures', 'slide', 'code', 'hold', 'other']; ok('every kind says who and what', Object.values(T.kinds).every((k) => ['self', 'person', 'either'].includes(k.who) && ASKS.includes(k.asks))); ok('the answers above ask for everything a check can ask for', ASKS.every((x) => met.has(x)), ASKS.filter((x) => !met.has(x)));
  const upper = [...T.pages, ...T.data, ...T.widgets, ...T.refusals].flatMap((r) => r.marks.flat()).concat(...Object.values(T.words)).filter((w) => w !== w.toLowerCase()); ok('all its words are lower case', !upper.length, upper);
  ok('cookies that come with ordinary pages are no pass', !kinds.some((k) => (T.kinds[k].pass ?? []).some((c) => /^__ddg|^datadome|^_px|^bm_|cookie-verification/.test(c))));
  // Nothing in it that would do more than look.
  ok('it only looks', !/document\.cookie\s*=(?!\\)|\bfetch\(|XMLHttpRequest|crypto|createElement|window\.open|location\s*=/.test(read('src/siteChecks.ts').replace(/^\s*(\/\/|\*|\/\*).*$/gm, '')));
  // An ordinary page costs next to nothing, a hostile one not much more.
  const big = `<!doctype html><html><body>${'<a href="/w/1"><img src="/1.webp" alt="One work"></a><p>Some words about it</p>'.repeat(900)}</body></html>`; const time = (body, n) => { const t = performance.now(); for (let i = 0; i < n; i++) M.judge({ status: 200, headers: { 'content-type': 'text/html' }, body }); return (performance.now() - t) / n; };
  time(big, 30); const ms = time(big, 50); ok('64 KB of an ordinary page: a few milliseconds at most', ms < 8, ms);
  const nasty = ['<!--', '<script ', '<a ', '<', 'document.cookie=', '<input ', 'data:;base64,'].map((x) => [x, Math.max(...[200, 403].map((status) => { const t = performance.now(); M.judge({ status, body: '<html>' + x.repeat(65536 / x.length) }); return performance.now() - t; }))]); ok('a page made to be slow is not', nasty.every((x) => x[1] < 1500), nasty);
  console.log(fails ? `sitechecks: ${fails} FAILED` : 'sitechecks: passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
