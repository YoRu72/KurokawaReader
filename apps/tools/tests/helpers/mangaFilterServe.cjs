// The page of mangaFilterPage.ts, built into a folder of its own and served beside the app's own styles (dist/).
const http = require('node:http'); const fs = require('node:fs'); const os = require('node:os'); const path = require('node:path'); const esbuild = require('esbuild');
const { READER } = require('./mangaPageServe.cjs');
const ROOT = path.join(__dirname, '..', '..'); const DIST = path.join(ROOT, 'dist');
const MIME = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml' };
const STYLE = `body{margin:0}#app.rv{display:flex;flex-direction:row;height:100vh;min-height:0;padding:0!important;background:var(--md-surface);color:var(--md-on-surface);font:14px/1.4 var(--font-ui)}.rv main{flex:1;min-width:0;overflow:auto;padding:12px 16px}html.pc .rv main{padding:18px 26px 18px 36px}.rv-top{display:flex;align-items:center;font-weight:600}.rv-top .grow{flex:1}.rv-side{flex:none;height:100%}.rv-side[hidden]{display:none}
.rv-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px 12px;padding:12px 0}html.pc .rv-grid{grid-template-columns:repeat(auto-fill,minmax(124px,1fr))}.rv-card img{display:block;width:100%;aspect-ratio:.7;object-fit:cover;border-radius:14px}.rv-card b,.rv-card small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.rv-card b{margin-top:7px;font-size:13px}.rv-card small{color:var(--md-on-surface-variant)}`;
/** `cover`: a folder of pictures served under /cover/; `page`: another page of this folder in its place. */
async function serve(o = {}) {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mfilter-'));
  await esbuild.build({ entryPoints: { page: path.join(__dirname, o.page || 'mangaFilterPage.ts') }, bundle: true, plugins: [READER], splitting: true, format: 'esm', target: 'es2022', outdir: out, chunkNames: 'c-[hash]', loader: { '.ttf': 'file', '.woff2': 'file', '.svg': 'file' }, logLevel: 'error', define: { __APP_VERSION__: '"0"', __REPO_SLUG__: '"x/y"' } });
  const html = `<!doctype html><html data-ui="dark" data-theme="classic" data-accent="graphite" data-dark="default"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover"><link rel="stylesheet" href="/assets/app.css"><style>${STYLE}</style></head><body><script type="module" src="/t/page.js"></script></body></html>`;
  const web = http.createServer((req, res) => {
    const p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html); return; }
    const f = p.startsWith('/t/') ? path.join(out, path.basename(p)) : p.startsWith('/cover/') && o.cover ? path.join(o.cover, path.basename(p)) : path.join(DIST, path.normalize(p));
    fs.readFile(f, (e, b) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' }); res.end(b); } });
  }); await new Promise((r) => web.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${web.address().port}`, close: () => { web.close(); fs.rmSync(out, { recursive: true, force: true }); } };
}
module.exports = { serve };
