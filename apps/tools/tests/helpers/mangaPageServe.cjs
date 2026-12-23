// One page of tests/helpers built into a folder of its own and served beside the app's own styles (dist/).
const http = require('node:http'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..', '..'); const DIST = path.join(ROOT, 'dist');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
/** (The manga reader covers the page it was opened from: here only the address it would have is gone to.) */
const READER = { name: 'reader', setup(b) { b.onResolve({ filter: /^\.\/reader$/ }, (a) => (/[\\/]views[\\/]manga[\\/]\w+\.ts$/.test(a.importer) ? { path: path.join(__dirname, 'readerNoted.ts') } : undefined)); } };
/** `entry`: a file of tests/helpers. */
async function serve(entry) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mpage-'));
  await esbuild.build({ entryPoints: { page: path.join(__dirname, entry) }, bundle: true, plugins: [READER], splitting: true, format: 'esm', target: 'es2022', outdir: out, chunkNames: 'c-[hash]', loader: { '.ttf': 'file', '.woff2': 'file', '.svg': 'file' }, logLevel: 'error', define: { __APP_VERSION__: '"0"', __REPO_SLUG__: '"x/y"' } });
  const html = '<!doctype html><html data-ui="dark" data-theme="classic" data-accent="graphite" data-dark="default"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="/assets/app.css"></head><body><script type="module" src="/t/page.js"></script></body></html>';
  const web = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); return; }
    const f = p.startsWith('/t/') ? path.join(out, path.basename(p)) : path.join(DIST, path.normalize(p));
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(b); } });
  }); await new Promise((r) => web.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${web.address().port}`, close: () => { web.close(); fs.rmSync(out, { recursive: true, force: true }); } };
}
module.exports = { serve, READER };
