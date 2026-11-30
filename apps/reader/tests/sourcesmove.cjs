// node tests/sourcesmove.cjs: the app's repository moved. An extension added from its add-on folder before the move
// (a word like «otl», or the manifest's address in the old repository) is read from the new address the next time
// the list loads; its key, name, folder and what was installed stay; any other repository is left exactly as it was.
// (The app's own modules bundled into a blank page; nothing is fetched.)
const { chromium } = require('playwright'); const http = require('http'); const path = require('path'); const fs = require('fs'); const os = require('os');
const esbuild = require('esbuild');
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const SRC = path.resolve(__dirname, '../src');
const entry = path.join(os.tmpdir(), 'kr-sourcesmove-entry.ts');
fs.writeFileSync(entry, `import * as db from ${JSON.stringify(path.join(SRC, 'db'))}; import * as repos from ${JSON.stringify(path.join(SRC, 'sources/repos'))}; import * as home from ${JSON.stringify(path.join(SRC, 'repo'))};\n(window as any).T = { db, repos, home };\n`);
const code = esbuild.buildSync({ entryPoints: [entry], bundle: true, format: 'iife', write: false, platform: 'browser', logLevel: 'error', define: { 'import.meta.url': '"http://127.0.0.1/"' } }).outputFiles[0].text;
const server = http.createServer((req, res) => { if (req.url.startsWith('/t.js')) { res.setHeader('Content-Type', 'text/javascript'); res.end(code); return; } res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><meta charset="utf-8"><body></body>'); });

const OLD = 'https://raw.githubusercontent.com/Someone/KurokawaReader/main/repo/reader';
const stored = [
  { key: 'otlkey', url: `${OLD}/otl.json`, given: 'otl', name: 'Officially Translated Light Novels', kind: 'folder', addedAt: 1, items: [], folder: 'https://books.example/OTL/', flavor: 'h5ai', version: '1.2.0', error: 'HTTP 404' },
  { key: 'rankey', url: `${OLD.replace('/main/', '/refs/heads/main/')}/ranobe.json`, given: `${OLD}/ranobe.json`, name: 'Site', kind: 'site', addedAt: 2, items: [] },
  { key: 'awaykey', url: 'https://raw.githubusercontent.com/kawafurina/Kurokawapersonalstuff/main/repo/reader/otl.json', given: 'https://raw.githubusercontent.com/kawafurina/Kurokawapersonalstuff/main/repo/reader/otl.json', name: 'Away', kind: 'folder', addedAt: 4, items: [] },
  { key: 'other', url: 'https://raw.githubusercontent.com/someone-else/novels/main/index.json', given: 'https://github.com/someone-else/novels', name: 'Theirs', kind: 'lnreader', addedAt: 3, items: [{ id: 'a', name: 'A', lang: 'en', site: '', version: '1', icon: '', url: 'https://x.example/a.js' }] },
];

(async () => {
  await new Promise((r) => server.listen(0, r)); const port = server.address().port;
  const b = await chromium.launch(); const ctx = await b.newContext(); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  const outside = []; await p.route('**/*', (route) => { const u = route.request().url(); if (u.startsWith(`http://127.0.0.1:${port}/`)) return route.continue(); outside.push(u); return route.abort(); });
  try {
    await p.goto(`http://127.0.0.1:${port}/`); await p.addScriptTag({ url: '/t.js' }); await p.waitForFunction(() => !!window.T);
    await p.evaluate((s) => window.T.db.db.setMeta('sources:repos', s), stored);
    const r = await p.evaluate(async () => { const list = await window.T.repos.listRepos(); const again = await window.T.db.db.getMeta('sources:repos'); return { list, again, otl: window.T.home.addonUrl('reader/otl.json'), ranobe: window.T.home.addonUrl('reader/ranobe.json') }; });
    const [otl, ran, away, other] = r.list;
    ok('the word «otl» now points at the add-on folder where the repository is', otl.url === r.otl, otl.url);
    ok('… its key, name, folder, server and version are the same', otl.key === 'otlkey' && otl.name === stored[0].name && otl.folder === stored[0].folder && otl.flavor === 'h5ai' && otl.version === '1.2.0');
    ok('… and the old «not found» is cleared, so it is not shown as broken', !otl.error);
    ok('a manifest added by its old address follows the move as well', ran.url === r.ranobe && ran.key === 'rankey', ran.url);
    ok('one added while the app lived in its temporary home comes back too', away.url === r.otl && away.key === 'awaykey', away.url);
    ok('someone else\'s repository is left exactly as it was', JSON.stringify(other) === JSON.stringify(stored[3]));
    ok('the new addresses are kept, not worked out again on every start', JSON.stringify(r.again) === JSON.stringify(r.list));
    ok('nothing is fetched to do it', outside.length === 0, outside);
    ok('no page errors', errors.length === 0, errors);
  } finally { await b.close(); server.close(); }
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})();
