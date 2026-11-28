// Build script: bundles src/main.ts with esbuild, copies static files,
// vendors the pdf.js worker and writes a precaching service worker so the
// whole app works offline.
import * as esbuild from 'esbuild';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const args = new Set(process.argv.slice(2));
const watch = args.has('--watch');
const serve = args.has('--serve');

async function copyDir(src, dest, skip = null) {
  await fs.mkdir(dest, { recursive: true });
  for (const entry of await fs.readdir(src, { withFileTypes: true })) {
    if (skip?.test(entry.name)) continue;
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(s, d);
    else await fs.copyFile(s, d);
  }
}

async function walk(dir, base = dir, out = []) {
  for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(p, base, out);
    else out.push('/' + path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

async function copyStatic() {
  await fs.rm(dist, { recursive: true, force: true });
  await fs.mkdir(path.join(dist, 'assets'), { recursive: true });
  await copyDir(path.join(root, 'public'), dist);
  // pdf.js worker must be a separate file loaded by the browser.
  // Built from the readable worker with a small patch (ActualText in extracted text; see the script).
  const { buildPdfWorker } = await import('./patch-pdfjs.mjs');
  await buildPdfWorker(path.join(dist, 'assets', 'pdf.worker.min.mjs'));
  // pdf.js side resources: CMaps (CID fonts), standard fonts, image decoders (JPX/JBIG2 as WASM), ICC profiles.
  const pdfRoot = path.dirname(require.resolve('pdfjs-dist/package.json'));
  for (const dir of ['cmaps', 'standard_fonts', 'wasm', 'iccs']) {
    // (Not the script engine — pdf.js runs no PDF's scripts here — nor the decoders' fallbacks for an engine
    // without WebAssembly, which none of the app's has: a megabyte less in every build.)
    try { await copyDir(path.join(pdfRoot, dir), path.join(dist, 'assets', 'pdfjs', dir), /^(quickjs-eval\.|.*_nowasm_fallback\.js$)/); } catch { /* optional */ }
  }
  // libarchive's wasm (RAR, 7z, tar comics — src/comic/archive.worker.ts, fetched only when such a file is added; BSD 2-Clause).
  const la = path.join(path.dirname(require.resolve('libarchive.js/package.json')), 'dist');
  await fs.mkdir(path.join(dist, 'assets', 'libarchive'), { recursive: true });
  await fs.copyFile(path.join(la, 'libarchive.wasm'), path.join(dist, 'assets', 'libarchive', 'libarchive.wasm'));
}

/** The chunks the app's entry loads before anything is shown, declared in index.html so the browser fetches them
 *  all at once instead of discovering them one import at a time (a waterfall thirty-odd requests deep on a phone). */
let startupFonts = [];
async function preloadStartupChunks() {
  const assets = path.join(dist, 'assets');
  const seen = new Set(); const order = [];
  const visit = async (file) => {
    if (seen.has(file)) return; seen.add(file);
    let src = ''; try { src = await fs.readFile(path.join(assets, file), 'utf8'); } catch { return; }
    // Static imports only: `import{...}from"./chunk-x.js"` and `import"./chunk-x.js"` — dynamic ones are not startup.
    for (const m of src.matchAll(/(?:^|[;}\s])import(?:[^"'()]*?from)?\s*["'](\.\/[^"']+\.js)["']/g)) await visit(m[1].slice(2));
    if (file !== 'app.js') order.push(file);
  };
  await visit('app.js');
  // The strings and the interface font of the saved language only (an inline snippet reads kr.lang as src/i18n does):
  // an Arabic start carries neither the English table nor Inter's first fetch, an English one neither Arabic's nor Sultan's.
  const all = await fs.readdir(assets);
  const chunkOf = (n) => all.find((f) => new RegExp(`^chunk-${n}-[A-Z0-9]+\\.js$`).test(f));
  const strings = Object.fromEntries(['en', 'ar', 'ja', 'zh', 'ko'].map((l) => [l, l === 'en' ? [chunkOf('en')] : l === 'ar' ? [chunkOf('ar')] : [chunkOf(l), chunkOf('en')]]));
  const fontFiles = (await fs.readdir(path.join(assets, 'fonts'))).filter((f) => /^(Inter|Sultan-Medium)-/.test(f) && f.endsWith('.woff2'));
  const ui = { ar: fontFiles.find((f) => f.startsWith('Sultan-')), other: fontFiles.find((f) => f.startsWith('Inter-')) };
  startupFonts = fontFiles.map((f) => '/assets/fonts/' + f);
  const snippet = `<script>(function(){try{var L=['en','ar','ja','zh','ko'],l=localStorage.getItem('kr.lang');if(L.indexOf(l)<0){l='en';var n=navigator.languages||[navigator.language];for(var i=0;i<n.length;i++){var c=String(n[i]).toLowerCase().split('-')[0];if(L.indexOf(c)>=0){l=c;break}}}var M=${JSON.stringify(strings)},F=${JSON.stringify(ui)},d=document.head,k;(M[l]||[]).forEach(function(h){k=document.createElement('link');k.rel='modulepreload';k.href='assets/'+h;d.appendChild(k)});k=document.createElement('link');k.rel='preload';k.as='font';k.type='font/woff2';k.crossOrigin='anonymous';k.href='assets/fonts/'+(l==='ar'?F.ar:F.other);d.appendChild(k)}catch(e){}})()</script>`;
  const tags = [snippet, ...order.map((f) => `  <link rel="modulepreload" href="assets/${f}" />`)].join('\n');
  const html = path.join(dist, 'index.html');
  await fs.writeFile(html, (await fs.readFile(html, 'utf8')).replace('  <link rel="stylesheet" href="assets/app.css" />', `  <link rel="stylesheet" href="assets/app.css" />\n${tags}`));
  return order.length;
}

/** A slim build (the phone apps, KR_SLIM=1): the reading fonts rarely chosen and pdf.js's CJK character maps
 *  are left out of the package and fetched from the web app the first time they are needed (the fonts kept on
 *  the device once fetched) — two and a half megabytes less in every APK. What was left out is written to
 *  dist/slim.json for the app to read. */
const SLIM_FONTS = new Set(['EB Garamond', 'Vollkorn', 'Source Serif', 'Bitter', 'Gelasio', 'Crimson Pro', 'TeX Gyre Termes']);
async function slimDown() {
  if (!process.env.KR_SLIM) return;
  const cssPath = path.join(dist, 'assets', 'app.css');
  let css = await fs.readFile(cssPath, 'utf8');
  const fonts = {};
  css = css.replace(/@font-face\{[^}]*\}/g, (block) => {
    const fam = /font-family:\s*"?([^;"]+)"?;/.exec(block)?.[1]?.trim(); const file = /url\("?\.?\/?fonts\/([^")]+)"?\)/.exec(block)?.[1];
    if (!fam || !file || !SLIM_FONTS.has(fam)) return block;
    (fonts[fam] ??= []).push({ file, weight: /font-weight:\s*([^;}]+)/.exec(block)?.[1]?.trim() ?? '400', style: /font-style:\s*([^;}]+)/.exec(block)?.[1]?.trim() ?? 'normal' });
    return '';
  });
  await fs.writeFile(cssPath, css);
  for (const list of Object.values(fonts)) for (const f of list) await fs.rm(path.join(dist, 'assets', 'fonts', f.file), { force: true });
  await fs.rm(path.join(dist, 'assets', 'pdfjs', 'cmaps'), { recursive: true, force: true });
  await fs.writeFile(path.join(dist, 'slim.json'), JSON.stringify({ cmaps: true, fonts }));
  // (The page says it is a slim one, so a full build does not ask for a slim.json it does not have.)
  const page = path.join(dist, 'index.html'); await fs.writeFile(page, (await fs.readFile(page, 'utf8')).replace('<html lang="en">', '<html lang="en" data-slim>'));
  console.log(`Slim build: ${Object.keys(fonts).length} font families and the CJK character maps left to the web app`);
}

async function writeServiceWorker() {
  const files = (await walk(dist)).filter((f) => f !== '/sw.js' && !f.endsWith('.map'));
  // Installed at once: the app itself (its page, code, styles, icons, the two fonts it preloads). The rest —
  // the samples, pdf.js's resources and worker, the other fonts — is kept the first time it is used: an install
  // of a few megabytes, not eighteen.
  const preloadFonts = new Set(startupFonts);
  const pre = files.filter((f) => !f.startsWith('/samples/') && !f.startsWith('/assets/pdfjs/') && f !== '/assets/pdf.worker.min.mjs' && f !== '/assets/archiveworker.js' && !/\.wasm$/.test(f) && (!f.startsWith('/assets/fonts/') || preloadFonts.has(f)));
  const version = Date.now().toString(36);
  const sw = `// Generated by scripts/build.mjs — the app precached for offline use, its other files kept when first used.
const CACHE = 'kurokawa-${version}';
const BASE = new URL(self.registration.scope).pathname.replace(/\\/$/, '');
const ASSETS = new Set(${JSON.stringify(['/', ...files], null, 0)}.map((p) => BASE + p));
const PRE = ${JSON.stringify(['/', ...pre], null, 0)}.map((p) => BASE + p);
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== 'kurokawa-ext').map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET') return;
  // Optional components fetched once from a CDN (the Japanese dictionary): cache-first, kept across app updates.
  if (url.host === 'cdn.jsdelivr.net' && (url.pathname.includes('/kuromoji') || url.pathname.includes('/pinyin-pro'))) {
    e.respondWith(caches.open('kurokawa-ext').then((c) => c.match(e.request).then((hit) => hit || fetch(e.request).then((res) => { if (res.ok) c.put(e.request, res.clone()); return res; }))));
    return;
  }
  if (url.origin !== location.origin) return;
  // Book files streamed from device storage (Capacitor) and anything that is not an app asset stay out of the cache.
  if (url.pathname.startsWith('/_capacitor_') || !(url.pathname === BASE + '/' || ASSETS.has(url.pathname) || url.pathname.startsWith(BASE + '/assets/'))) return;
  e.respondWith(
    caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(BASE + '/index.html')))
  );
});
`;
  await fs.writeFile(path.join(dist, 'sw.js'), sw);
}

// A stylesheet named *.lazy.css, and the shared theme module's (src/theme/*.css), is not part of app.css: it comes into the code that imports it as minified text, put
// in the page only when that code wants it (the interface styles' glass, src/theme/ — nothing of it in the page with
// the Classic style).
const lazyCss = { name: 'lazy-css', setup(b) { b.onLoad({ filter: /(\.lazy\.css|[\\/]src[\\/]theme[\\/][a-z]+\.css)$/ }, async (a) => ({ contents: (await esbuild.transform(await fs.readFile(a.path, 'utf8'), { loader: 'css', minify: !watch && !process.env.NOMINIFY, target: ['chrome100', 'safari16'] })).code, loader: 'text' })); } };

const buildOptions = {
  entryPoints: { app: path.join(root, 'src/main.ts'), scanworker: path.join(root, 'src/scanworker.ts'), pdflayout: path.join(root, 'src/pdflayout.worker.ts'), pdf2docxlane: path.join(root, 'src/pdf2docx.lane.ts'), pdfjsport: path.join(root, 'src/pdfjsport.worker.ts'), pdf2docxfonts: path.join(root, 'src/pdf2docx.fonts.worker.ts'), thumbworker: path.join(root, 'src/sources/thumb.worker.ts'), pdftoolsworker: path.join(root, 'src/pdftools.worker.ts'), archiveworker: path.join(root, 'src/comic/archive.worker.ts') },
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: ['es2022', 'chrome100', 'safari16', 'firefox110'],
  outdir: path.join(dist, 'assets'),
  entryNames: '[name]',
  splitting: true,
  chunkNames: 'chunk-[name]-[hash]',
  assetNames: 'fonts/[name]-[hash]',
  minify: !watch && !process.env.NOMINIFY, charset: 'utf8',
  // (Source maps were a third of what the apps carry — 11 MB of 29 — and no reader uses them: made for a
  // development build, or when asked with KR_MAPS=1.)
  sourcemap: watch || !!process.env.KR_MAPS,
  loader: { '.ttf': 'file', '.woff2': 'file', '.svg': 'file' },
  // (libarchive's emscripten glue names Node's "module" in a branch a browser never takes.)
  external: ['module'],
  logLevel: 'info',
  plugins: [(await import('./patch-pdfjs.mjs')).pdfjsMainPlugin, lazyCss],
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"', __APP_VERSION__: JSON.stringify(JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8')).version), __REPO_SLUG__: JSON.stringify(process.env.GITHUB_REPOSITORY || 'kawafurina/Kurokawapersonalstuff') },
};

// The extension sandbox's runtime: built alone (no app code, no chunks), inlined into a frame at run time.
const runtimeOptions = {
  entryPoints: { 'ext-runtime': path.join(root, 'src/sources/ext/rt/runtime.ts') },
  bundle: true, format: 'iife', platform: 'browser', target: ['es2020', 'chrome90', 'safari15', 'firefox100'],
  outdir: path.join(dist, 'assets'), entryNames: '[name]', minify: !watch && !process.env.NOMINIFY, charset: 'utf8', sourcemap: false, logLevel: 'warning',
};

await copyStatic();
if (watch || serve) {
  const ctx = await esbuild.context(buildOptions);
  const rctx = await esbuild.context(runtimeOptions);
  if (watch) { await ctx.watch(); await rctx.watch(); }
  else { await ctx.rebuild(); await rctx.rebuild(); }
  if (!watch) await preloadStartupChunks();
  await writeServiceWorker();
  if (serve) {
    const { hosts, port } = await ctx.serve({ servedir: dist, port: 5173 });
    console.log(`KurokawaReader → http://${hosts?.[0] ?? '127.0.0.1'}:${port}`);
  }
} else {
  // (KR_META=1: the bundle's map written beside it — what each chunk is made of — for size work.)
  const built = await esbuild.build({ ...buildOptions, metafile: !!process.env.KR_META });
  if (built.metafile) await fs.writeFile(path.join(root, 'meta.json'), JSON.stringify(built.metafile));
  await esbuild.build(runtimeOptions);
  const n = await preloadStartupChunks();
  await slimDown();
  await writeServiceWorker();
  console.log(`Built → dist/ (${n} startup chunks preloaded)`);
}
