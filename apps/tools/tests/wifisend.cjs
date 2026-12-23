// node tests/wifisend.cjs — «Share over Wi-Fi» (src/downloads/wifiSheet.ts, wifiPage.ts; the phone's KtShareServer.java,
// the computer's sharelogic.rs):
//  1. the servers' rules alone: the Rust (`rustc --test`), the phone's server over real sockets (tests/native/share.sh: a
//     ZIP listed back, uploads refused when off, «..» in a name…), and both write the same ZIP records (KT_REQUIRE_NATIVE=1
//     makes rustc and javac required);
//  2. the page's template: hostile words stay words, its script reads;
//  3. the app on a phone (English, Arabic) and a computer with a pretended server: from Files (one and several), the code
//     and the address, the switch, closing leaves it going (Stop in the message), opened again it is the same share and
//     others can be added, ended by itself is said;
//  4. the page the app made, served by the phone's own server to a browser: names, folders, Play, Open, ranges, the ZIP,
//     sending back with the switch on and off, the end of the share.
// Local servers and made-up files only. Screenshots with KT_SHOTS=<dir>.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { execFileSync, spawn } = require('node:child_process'); const esbuild = require('esbuild');
const { menu, rowOf, F, K } = require('./filesextras-lib.cjs');
const ROOT = path.join(__dirname, '..'); const SHOTS = process.env.KT_SHOTS || ''; const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ktws-')); const CLASSES = path.join(TMP, 'classes');
let fails = 0; const ok = (n, c, x) => { console.log(c ? 'ok  ' : 'FAIL', n, c ? '' : JSON.stringify(x ?? '').slice(0, 700)); if (!c) fails++; };
const has = (cmd, v) => { try { execFileSync(cmd, [v], { stdio: 'ignore' }); return true; } catch { return false; } }; const need = process.env.KT_REQUIRE_NATIVE === '1';

/* ---------- 1. the servers' rules ---------- */
const JAVA = has('javac', '-version');
{
  let rust = null, java = null; const recs = (s) => [...s.matchAll(/^.*?(REC [0-9a-f ]+)$/gm)].map((m) => m[1]).join('\n');
  if (has('rustc', '--version')) {
    const src = path.join(ROOT, 'desktop-tauri/src-tauri/src'); const mod = (f, n, v = '') => `#[path=${JSON.stringify(f)}] ${v}mod ${n};\n`;
    fs.writeFileSync(path.join(TMP, 'core.rs'), mod(path.join(ROOT, 'core/kt-core/src/archsafe.rs'), 'archsafe', 'pub ')); fs.writeFileSync(path.join(TMP, 'all.rs'), '#![allow(dead_code)]\n' + mod(path.join(src, 'lanlogic.rs'), 'lanlogic') + mod(path.join(src, 'sharelogic.rs'), 'sharelogic'));
    try { const o = { cwd: TMP, encoding: 'utf8', stdio: 'pipe' }; execFileSync('rustc', ['--edition', '2021', '--crate-type', 'rlib', '--crate-name', 'kt_core', 'core.rs'], o); execFileSync('rustc', ['--edition', '2021', '--test', 'all.rs', '-L', '.', '--extern', 'kt_core=libkt_core.rlib', '-o', 't'], o); rust = execFileSync(path.join(TMP, 't'), ['--nocapture', '--test-threads=1'], o); ok('sharelogic.rs: its tests pass', /test result: ok/.test(rust), rust); }
    catch (e) { ok('sharelogic.rs: its tests pass', false, String(e.stdout || '') + String(e.stderr || e.message)); }
  } else ok('rustc here (or not required)', !need);
  if (JAVA) { try { java = execFileSync('sh', [path.join(__dirname, 'native/share.sh')], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, SHARE_OUT: CLASSES } }); ok('KtShareServer: the server over real sockets', /share: ok/.test(java), java.replace(/^REC.*\n/gm, '')); } catch (e) { ok('KtShareServer: the server over real sockets', false, String(e.stdout || '').replace(/^REC.*\n/gm, '') + String(e.stderr || e.message)); } }
  else ok('javac here (or not required)', !need);
  if (rust && java) ok('both write the same ZIP records', recs(rust).length > 500 && recs(rust) === recs(java), [recs(rust).slice(0, 200), recs(java).slice(0, 200)]);
}

/* ---------- 2. the page ---------- */
{
  const out = esbuild.buildSync({ entryPoints: [path.join(ROOT, 'src/downloads/wifiPage.ts')], bundle: true, write: false, format: 'cjs' }).outputFiles[0].text; const m = { exports: {} }; new Function('module', 'exports', out)(m, m.exports);
  const T = new Proxy({}, { get: (_t, k) => `</script><b>"'${String(k)}&` }); const pg = m.exports.wifiPage({ lang: 'ar', rtl: true, text: T });
  ok('hostile words stay words', !/<b>"/.test(pg.replace(/<b dir="auto">/g, '')) && (pg.match(/<\/script>/g) || []).length === 1, pg.slice(0, 300)); ok('right to left in Arabic', /<html lang="ar" dir="rtl">/.test(pg));
  let e = ''; try { new Function(pg.slice(pg.indexOf('<script>') + 8, pg.indexOf('</script>'))); } catch (x) { e = String(x); } ok('its script reads', !e, e);
  ok('every mark the servers know', ['<!--row-->', '<!--/row-->', '<!--many-->', '<!--play-->', '<!--open-->', '<!--dir-->', '{{name}}', '{{dir}}', '{{size}}', '{{get}}', '{{view}}', '{{zip}}', '{{count}}', '{{total}}', '{{up}}'].every((x) => pg.includes(x)) && !/https?:\/\//.test(pg));
}

/* ---------- 3. the app ---------- */
const fake = (pc) => {
  const st = { running: false, idle: false, url: null, files: 0, bytes: 0, sent: 0, hits: 0, received: 0, got: 0, upload: false, into: pc ? 'C:\\Users\\Sam\\Downloads\\Kurokawa' : '/storage/emulated/0/Download/Kurokawa', chosen: [] }; window.__st = st; window.__asked = []; const out = () => ({ ...st, chosen: [...st.chosen] });
  const api = {
    shareWifi: async (o) => { window.__asked.push(o); if (!o.paths) { st.upload = st.running && o.upload; return out(); } if (o.add) { st.files += o.paths.length; st.chosen.push(...o.paths); return out(); } Object.assign(st, { running: true, idle: false, url: 'http://192.168.1.23:41877/9f2c41d07be3/', files: o.paths.length, bytes: 734003200, sent: 0, hits: 0, got: 0, received: 0, upload: false, chosen: [...o.paths] }); return out(); },
    shareWifiStop: async () => { window.__asked.push('stop'); Object.assign(st, { running: false, url: null, chosen: [] }); }, shareWifiStatus: async () => out() };
  if (pc) window.kurokawaTools = { ...(window.kurokawaTools || {}), ...api }; else Object.assign(window.Capacitor.Plugins.KurokawaTools, api);
};
async function app(browser, port, z, lang, pc) {
  const L = (s) => `[${lang}${pc ? ', computer' : ', phone'}] ${s}`; const ar = lang === 'ar'; const { page: p, errors } = await F.open(browser, { lang, pc, z, width: 412, height: 915 }); if (pc) await p.setViewportSize({ width: 1440, height: 900 }); await p.addInitScript(fake, pc);
  await p.goto(`http://localhost:${port}/#/files?p=${encodeURIComponent(K)}`); await p.waitForSelector('.files-row'); await p.waitForTimeout(500);
  const names = await p.$$eval('.files-row .files-name', (e) => e.map((x) => x.title).filter((n) => /\.\w{2,4}$/.test(n))); const [n1, n2] = names; const word = ar ? 'مشاركة عبر' : 'Share over'; const asked = () => p.evaluate(() => window.__asked); const text = () => p.evaluate(() => document.querySelector('.sheet .sheet-body')?.innerText ?? '');
  await menu(p, n1); const row = p.locator('.sheet .dest-row', { hasText: word }).first(); ok(L('in a file\'s menu'), await row.count() === 1); await row.click(); await p.waitForSelector('.sheet .qr-box svg');
  const a = (await asked())[0]; ok(L('the server is told the file, its name, the page, the words of the notification'), a.paths.length === 1 && a.paths[0] === `${K}/${n1}` && a.names[0] === n1 && /<!--row-->/.test(a.page) && a.units.length === 5 && a.note.title && /\{n\}/.test(a.note.sent), { ...a, page: 0 });
  const sheet = await text(); ok(L('the address, the files and their size'), /192\.168\.1\.23:41877/.test(sheet) && /1 ·/.test(sheet) && /MB|م/.test(sheet), sheet);
  const sw = p.locator('.sheet .ws-up input'); ok(L('sending back is off at first'), !(await sw.isChecked())); const box = await p.evaluate(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(); const s = document.querySelector('.sheet'); return { h: Math.min(r('.ws-url').height, r('.ws-up').height), over: s.scrollWidth > s.clientWidth + 1 }; }); ok(L('its controls are high enough to touch, nothing sticks out'), box.h >= (pc ? 36 : 47.5) && !box.over, box);
  await sw.click(); await p.waitForTimeout(150); ok(L('the switch asks the server'), JSON.stringify((await asked()).at(-1)) === '{"upload":true}' && await sw.isChecked());
  await p.evaluate(() => Object.assign(window.__st, { hits: 1, sent: 356515840 })); await p.waitForTimeout(1800); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `send-sheet-${pc ? 'pc' : 'phone'}-${lang}.png`) });
  await p.keyboard.press('Escape'); await p.waitForSelector('.toast .toast-act'); const running = () => p.evaluate(() => window.__st.running); ok(L('closing leaves it going, and says so with Stop'), await running() && !(await p.$('.sheet .qr-box'))); if (SHOTS && !pc) await p.screenshot({ path: path.join(SHOTS, `send-goes-on-${lang}.png`) });
  // Several chosen, one of them shared already: the running share, and the new one offered.
  if (pc) { await rowOf(p, n1).click(); await rowOf(p, n2).click({ modifiers: ['Control'] }); } else { await rowOf(p, n1).locator('.files-main').click({ delay: 700 }); await rowOf(p, n2).locator('.files-main').click(); await p.waitForTimeout(300); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `send-files-selected-${lang}.png`) }); }
  const hit = p.locator(`.sheet .dest-row:has-text("${word}"), button[aria-label^="${word}"]`).locator('visible=true').first(); if (!(await hit.count())) { await p.locator(pc ? '.files-selbar button[data-icon="more"]' : 'button[data-slot="more"]').locator('visible=true').first().click(); await p.waitForSelector('.sheet .dest-row'); }
  ok(L('in the selection\'s sheet'), await hit.count() === 1); await hit.click(); await p.waitForSelector('.sheet .ws-other'); ok(L('no word left over it that it goes on'), !(await p.$('.toast .toast-act'))); ok(L('opened again: the running share, one new file offered'), await p.locator('.sheet .qr-box svg').count() === 1 && /1/.test(await p.locator('.ws-other p').innerText())); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `send-more-${pc ? 'pc' : 'phone'}-${lang}.png`) });
  await p.locator('.ws-other .btn').first().click(); await p.waitForTimeout(400); const add = (await asked()).at(-1); ok(L('only the new one is added, the share stays'), add.add === true && add.paths.length === 1 && add.paths[0] === `${K}/${n2}` && !(await p.$('.ws-other')) && await running(), add);
  if (!pc) { await p.evaluate(() => Object.assign(window.__st, { files: 5000 })); await p.waitForFunction(() => /5[٬,]?000|٥٬?٠٠٠/.test(document.querySelector('.sheet .ws-line:not([hidden]) + .ws-dim:not([hidden])')?.innerText ?? ''), null, { timeout: 5000 }).then(() => ok(L('at the most files one share takes, that is said'), true), () => ok(L('at the most files one share takes, that is said'), false)); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `send-most-${lang}.png`) }); }
  // It ended by itself; again; stopped by the button.
  await p.evaluate(() => Object.assign(window.__st, { running: false, idle: true, url: null, chosen: [] })); await p.waitForFunction(() => /30/.test(document.querySelector('.sheet .sheet-body')?.innerText ?? '')); await p.locator('.sheet .sheet-actions .btn').click(); await p.waitForSelector('.sheet .qr-box svg'); ok(L('ended by itself is said, and it starts again with what was chosen'), (await asked()).at(-1).paths.length === 2);
  await p.locator('.sheet .sheet-actions .btn').click(); await p.waitForTimeout(400); ok(L('Stop stops it'), !(await running()) && !(await p.$('.sheet')));
  if (!pc) { // The Videos page: one video's menu, then the selection's bar.
    await p.evaluate(() => { const v = (id, n) => ({ id, path: `/sdcard/Movies/${n}`, name: n, folder: 'Movies', dir: '/sdcard/Movies', duration: 1440000, size: 3e8, width: 1920, height: 1080, mtime: Date.now() - id * 1000 }); Object.assign(window.Capacitor.Plugins.KurokawaTools, { mediaAccess: async () => ({ granted: true }), mediaVideos: async () => ({ videos: [v(1, 'Alpha.mkv'), v(2, 'Beta.mkv')] }), videoThumb: async () => { throw new Error('none'); } }); location.hash = '#/videos?tab=phone&folder=%2Fsdcard%2FMovies'; });
    await p.waitForSelector('.video-row[data-path$="Beta.mkv"]'); await p.click('.video-row[data-path$="Alpha.mkv"] .icon-btn'); await p.locator('.sheet .dest-row', { hasText: word }).click(); await p.waitForSelector('.sheet .qr-box svg'); const v1 = (await asked()).at(-1); await p.locator('.sheet .sheet-actions .btn').click(); await p.waitForTimeout(400);
    await p.dispatchEvent('.video-row[data-path$="Beta.mkv"]', 'contextmenu'); await p.waitForSelector('.vl-selbar:not([hidden])'); await p.click(`.vl-selbtn[aria-label^="${word}"]`); await p.waitForSelector('.sheet .qr-box svg'); const v2 = (await asked()).at(-1); await p.locator('.sheet .sheet-actions .btn').click(); await p.waitForTimeout(400);
    ok(L('Videos: from a video\'s menu and from the selection'), v1.paths.join() === '/sdcard/Movies/Alpha.mkv' && v2.paths.join() === '/sdcard/Movies/Beta.mkv', [v1.paths, v2.paths]);
  }
  if (!pc) { // Handed over by Android's Share menu: the waiting files go into the sheet, once.
    await p.evaluate(() => { let l = [{ uri: 'content://media/42', name: 'Clip.mp4', size: 5e6, mime: 'video/mp4' }]; Object.assign(window.Capacitor.Plugins.KurokawaTools, { sharedPending: async () => ({ items: l }), sharedDrop: async (o) => { l = l.filter((x) => !o.uris.includes(x.uri)); } }); location.hash = '#/files?save=wifi&t=1'; });
    await p.waitForSelector('.sheet .qr-box svg'); const m = (await asked()).at(-1); ok(L('from the Share menu: its files shared, the address clean again'), m.paths.join() === 'content://media/42' && m.names.join() === 'Clip.mp4' && await p.evaluate(async () => location.hash === '#/files' && !(await window.Capacitor.Plugins.KurokawaTools.sharedPending()).items.length), { ...m, page: 0 });
  }
  ok(L('no page error'), !errors.length, errors); await p.close(); return a;
}

/* ---------- 4. the page itself, from the phone's server ---------- */
async function served(browser, asked) {
  const dir = path.join(TMP, 'Shared'); const put = (n, t) => { fs.mkdirSync(path.dirname(path.join(dir, n)), { recursive: true }); fs.writeFileSync(path.join(dir, n), t); }; const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
  put('Lantern Grove - 03 «The <long> way home» (1080p) [B6A1C0D2] a name too long for one line.mp4', Buffer.alloc(3e6, 7)); put('Season 1/أغنية النهاية "كاريوكي".mkv', Buffer.alloc(1500, 1)); put('Season 1/Extras/notes.txt', 'text'); put('poster.png', png);
  const file = (l, s) => { const f = path.join(TMP, `page-${l}.html`); fs.writeFileSync(f, s); return f; };
  const v = spawn('java', ['-Dfile.encoding=UTF-8', '-cp', CLASSES, 'ShareT', 'serve', dir, file('en', asked.en.page)], { env: { ...process.env, LC_ALL: 'C.UTF-8' } }); let buf = ''; let wake = null; v.stdout.on('data', (d) => { buf += d; wake?.(); }); const line = async () => { while (!buf.includes('\n')) await new Promise((r) => { wake = r; }); const i = buf.indexOf('\n'); const l = buf.slice(0, i); buf = buf.slice(i + 1); return l; }; const say = async (s) => { v.stdin.write(s + '\n'); return line(); };
  const url = await line(); try {
    const open = async (width, height, dark) => { const c = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: width < 500 ? 2 : 1, colorScheme: dark ? 'dark' : 'light', hasTouch: width < 500, isMobile: width < 500 }); const p = await c.newPage(); p.errors = []; p.on('pageerror', (e) => p.errors.push(String(e))); p.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_/.test(m.text())) p.errors.push(m.text()); }); await p.goto(url); return p; };
    const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, n), fullPage: true }); };
    const p = await open(360, 740, false); const rows = await p.$$eval('li', (l) => l.map((x) => ({ name: x.querySelector('b').textContent, small: x.querySelector('small').textContent, links: [...x.querySelectorAll('a')].map((a) => [a.textContent.trim(), a.getAttribute('href')]) })));
    ok('page: every name as it is, its folder and size', rows.length === 4 && rows[0].name.includes('«The <long> way home»') && rows[0].small === '2.9 MB' && rows[1].small.includes('Season 1') && rows.some((r) => r.name === 'أغنية النهاية "كاريوكي".mkv'), rows);
    ok('page: Play for a film the browser knows, Open for a picture, Download for all', JSON.stringify(rows.map((r) => r.links.map((l) => l[0]))) === '[["Play","Download"],["Download"],["Download"],["Open","Download"]]', rows.map((r) => r.links));
    const fit = await p.evaluate(() => ({ over: document.documentElement.scrollWidth > innerWidth, low: Math.min(...[...document.querySelectorAll('.b')].filter((x) => x.offsetParent).map((x) => x.getBoundingClientRect().height)) })); ok('page: fits 360 px, buttons 48 px high', !fit.over && fit.low >= 48, fit); await shot(p, 'send-page-360-en.png');
    const get = (h, o) => p.request.get(new URL(h, url).href, o); const film = await get(rows[0].links[0][1], { headers: { Range: 'bytes=10-19' } }); ok('page: Play streams a part as video', film.status() === 206 && film.headers()['content-type'] === 'video/mp4' && (await film.body()).length === 10);
    const zip = await get(await p.locator('header a').getAttribute('href')); const zf = path.join(TMP, 'all.zip'); fs.writeFileSync(zf, await zip.body()); let list = ''; try { list = execFileSync('python3', ['-I', '-c', 'import sys,zipfile;z=zipfile.ZipFile(sys.argv[1]);print(z.testzip(),"|".join(z.namelist()))', zf], { encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf8' } }); } catch (e) { list = String(e); } ok('page: Download all, a whole ZIP with its folders', list.startsWith('None ') && list.includes('Season 1/أغنية النهاية _كاريوكي_.mkv') && list.includes('Season 1/Extras/notes.txt') && list.includes('poster.png'), list);
    ok('page: nothing to send with the switch off', !(await p.locator('#up').isVisible())); await say('up on'); await p.waitForSelector('#box', { state: 'visible' }); const up = (name) => p.setInputFiles('#inp', [{ name, mimeType: 'text/plain', buffer: Buffer.from('back') }]);
    await up('تقرير "٢".txt'); await p.waitForFunction(() => document.querySelector('#ups .st')?.textContent === 'Sent'); await up('report.txt'); await p.waitForFunction(() => document.querySelectorAll('#ups li').length === 2 && [...document.querySelectorAll('#ups .st')].every((x) => x.textContent === 'Sent')); ok('page: files sent back, a name any system holds', fs.readdirSync(dir + '-got').sort().join('|') === 'report.txt|تقرير _٢_.txt', fs.readdirSync(dir + '-got')); await shot(p, 'send-page-360-en-sending.png');
    await say('up off'); await up('late.txt'); await p.waitForFunction(() => document.querySelectorAll('#ups .st.e').length === 1); ok('page: refused once the switch is off, with Try again', !fs.existsSync(path.join(dir + '-got', 'late.txt')) && await p.locator('#ups button:visible').count() === 1);
    await say('page ' + file('ar', asked.ar.page)); await say('up on'); const q = await open(360, 740, true); await q.waitForSelector('#box', { state: 'visible' }); ok('page: Arabic, right to left, fits', await q.evaluate(() => document.documentElement.dir === 'rtl' && document.documentElement.scrollWidth <= innerWidth) && /تنزيل الكل/.test(await q.innerText('header'))); await shot(q, 'send-page-360-ar-dark.png');
    await say('page ' + file('en', asked.en.page)); const w = await open(1440, 900, false); await w.waitForSelector('#box', { state: 'visible' }); await shot(w, 'send-page-1440-en.png'); await say('page ' + file('ar', asked.ar.page)); const wa = await open(1440, 900, true); await wa.waitForSelector('#box', { state: 'visible' }); await shot(wa, 'send-page-1440-ar-dark.png');
    v.stdin.write('stop\n'); await w.waitForSelector('#end', { state: 'visible', timeout: 20000 }); ok('page: says when the share has ended', true); ok('page: no error', ![p, q, w, wa].some((x) => x.errors.length), [p, q, w, wa].flatMap((x) => x.errors));
  } finally { v.stdin.end(); setTimeout(() => v.kill(), 500).unref(); }
}

(async () => {
  if (process.argv[2] !== 'rules') {
    const z = await F.zipListing(); const srv = await F.serve(); const browser = await chromium.launch();
    try { const asked = { en: await app(browser, srv.address().port, z, 'en', false), ar: await app(browser, srv.address().port, z, 'ar', false) }; await app(browser, srv.address().port, z, 'en', true); if (JAVA) await served(browser, asked); }
    catch (e) { ok('the test ran to its end: ' + String((e && e.stack) || e).split('\n').slice(0, 4).join(' '), false); }
    finally { await browser.close(); srv.close(); }
  }
  fs.rmSync(TMP, { recursive: true, force: true }); console.log(fails ? `\n${fails} failed` : '\nall ok'); process.exit(fails ? 1 : 0);
})();
