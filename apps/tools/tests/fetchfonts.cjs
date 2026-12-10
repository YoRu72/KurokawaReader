// node tests/fetchfonts.cjs — scripts/fetch-fonts.mjs with a stubbed fetch (nothing downloaded): every pinned font has
// a SHA-256 and a file name mpv can read; a file is written only when its hash matches; one already there is kept
// unfetched; a wrong hash or a failed download throws and writes nothing.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const crypto = require('node:crypto');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!c) fails++; };
(async () => {
  const M = await import(path.join(__dirname, '..', 'scripts', 'fetch-fonts.mjs'));
  ok('four fonts pinned, each with a SHA-256', M.FONTS.length === 4 && M.FONTS.every((f) => /^[0-9a-f]{64}$/.test(f.sha256)));
  ok('only TTF / OTF (what libass reads)', M.FONTS.every((f) => /\.(ttf|otf)$/.test(f.file)));
  ok('Fredoka, Vazirmatn, Noto Sans JP', ['Fredoka', 'Vazirmatn', 'NotoSansJP'].every((n) => M.FONTS.some((f) => f.file.startsWith(n))));
  ok('no Amiri', !M.FONTS.some((f) => /amiri/i.test(f.file + f.url)));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kt-fetchfonts-')); const body = Buffer.from('a font, as far as the test knows');
  const sha = crypto.createHash('sha256').update(body).digest('hex'); let calls = 0;
  const stub = (status, buf) => async () => { calls++; return { ok: status === 200, status, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) }; };
  const list = [{ file: 'A.ttf', url: 'stub://a', sha256: sha }]; const quiet = () => {};
  let r = await M.fetchFonts({ dest: dir, list, fetchImpl: stub(200, body), log: quiet });
  ok('fetched and written when the hash matches', r[0].fetched && fs.readFileSync(path.join(dir, 'A.ttf')).equals(body));
  calls = 0; r = await M.fetchFonts({ dest: dir, list, fetchImpl: stub(200, body), log: quiet });
  ok('kept, not fetched again, when already there', !r[0].fetched && calls === 0);
  const bad = [{ file: 'B.ttf', url: 'stub://b', sha256: sha }];
  let threw = await M.fetchFonts({ dest: dir, list: bad, fetchImpl: stub(200, Buffer.from('other bytes')), log: quiet }).then(() => false, (e) => /checksum/.test(e.message));
  ok('a wrong hash throws, nothing written', threw && !fs.existsSync(path.join(dir, 'B.ttf')));
  threw = await M.fetchFonts({ dest: dir, list: bad, fetchImpl: stub(404, Buffer.alloc(0)), log: quiet }).then(() => false, (e) => /download failed/.test(e.message));
  ok('a failed download throws, nothing written', threw && !fs.existsSync(path.join(dir, 'B.ttf')));
  fs.rmSync(dir, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})();
