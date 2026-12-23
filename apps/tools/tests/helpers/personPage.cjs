// The head of a person's page (src/views/manga/personHead.ts) in the built app's shell, for tests/mangaperson.cjs and
// for looking at it: the app's own styles from dist/, the code bundled from src/, a plain page around it. Everything
// asked is answered by `answer(request)` and `picture(url)`; nothing leaves the machine.
const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const esbuild = require('esbuild');
const ROOT = path.join(__dirname, '..', '..'); const DIST = path.join(ROOT, 'dist');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => new Promise((res) => { const s = http.createServer((q, r) => { let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!f.startsWith(DIST) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r); }).listen(0, '127.0.0.1', () => res({ base: `http://127.0.0.1:${s.address().port}/`, close: () => s.close() })); });
let bundle = null;
const code = async () => (bundle ??= (await esbuild.build({ stdin: { contents: `
  import { personHead } from './src/views/manga/personHead'; import { h, icon } from './src/ui/dom'; import { loadLang, loadRest, getLang } from './src/i18n'; import { loadIcons } from './src/ui/iconLoad';
  export const ready = async () => { await loadLang(getLang()); await loadRest(); await loadIcons?.(); };
  export let head = null;
  /** The page: a bar with Back, the head, and something below it. */
  export function show(p, o = {}, follow = '') {
    head?.stop(); document.querySelector('.pt')?.remove(); head = personHead(p, o); if (follow) head.actions.append(h('button', { type: 'button', class: 'btn primary pt-follow' }, icon('bell'), follow));
    const view = h('div', { class: 'view pt' }, h('header', { class: 'topbar' }, h('button', { type: 'button', class: 'icon-btn' }, icon('back')), h('div', { class: 'title' })), h('main', { class: 'body' }, head.el, h('div', { class: 'pt-below' }, ...Array.from({ length: 12 }, () => h('i')))));
    const app = document.getElementById('app'); for (const x of app.children) if (x !== view) x.style.display = 'none'; app.append(view); return true;
  }`, resolveDir: ROOT, loader: 'ts' }, bundle: true, write: false, format: 'iife', globalName: '__mp', platform: 'browser', target: 'es2022', logLevel: 'error', loader: { '.css': 'text' } })).outputFiles[0].text);
const STYLE = '.pt .body{padding:0 0 40px;overflow:auto}.pt-below{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:12px;padding:20px 16px}html.pc .pt-below{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));padding:28px 32px}.pt-below i{aspect-ratio:2/3;border-radius:14px;background:var(--md-surface-container)}.pt-follow{height:48px;border-radius:24px;padding:0 26px;flex:1}html.pc .pt-follow{flex:none}';
async function open(br, base, { lang = 'en', pc = false, size, scale = 1, answer, picture, languages } = {}) {
  const ctx = await br.newContext({ viewport: size ?? (pc ? { width: 1440, height: 900 } : { width: 412, height: 915 }), deviceScaleFactor: scale, locale: lang === 'en' ? 'en-US' : lang, ...(pc ? {} : { hasTouch: true, isMobile: true }) });
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, async (r) => {
    const q = r.request(), url = q.url(); if (q.resourceType() === 'image') { const b = await picture?.(url); return b ? r.fulfill({ status: 200, headers: cors, contentType: b[0] === 0x89 ? 'image/png' : b[0] === 0xff ? 'image/jpeg' : 'image/svg+xml', body: b }) : r.fulfill({ status: 404, headers: cors, body: '' }); }
    try { const a = await answer({ url, method: q.method(), body: q.postData() ?? undefined }); return await r.fulfill({ status: a.status, headers: cors, contentType: 'application/json', body: a.body }); } catch { return r.abort().catch(() => undefined); }
  });
  const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message));
  await p.addInitScript(([l, mine]) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); if (mine) localStorage.setItem('kt.manga.prefs', JSON.stringify({ languages: mine })); window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; }, [lang, languages]);
  await p.goto(`${base}#/`); await p.waitForSelector('.downloads-view'); await p.addStyleTag({ content: STYLE }); await p.addScriptTag({ content: await code() }); await p.evaluate(() => window.__mp.ready()); return p;
}
module.exports = { serve, open };
