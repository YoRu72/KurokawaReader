// «Report a problem» and diagnostics, all on stand-ins (nothing reaches GitHub or any site): the form opens a new-issue
// link trimmed to what GitHub takes, with the severity, the files' names and the last errors — console errors and
// warnings among them, scrubbed of the app's own secret values, emails, addresses and user names —; the flight
// recorder saves a diagnostics .zip whose files are scrubbed too; a page that failed offers «Report this», filled with
// the failure; a computer's last crash (the shell's kt:lastCrash) shows its card once, scrubbed, and its «Report»
// opens the form; a run that only ended uncleanly is noted in the recorder, no card. Phone and computer, English and
// Arabic. KT_SHOTS=<folder> saves the pictures.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib'); const os = require('node:os');
const DIST = path.join(__dirname, '..', 'dist'); const SHOTS = process.env.KT_SHOTS || '';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' };
const serve = () => http.createServer((req, res) => { let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html'; const f = path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; } res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 1500))); if (!c) fails++; };
const SECRET = 'S3cr3tValue99'; const TOKEN = 'tok-abc-123456';
const SETTINGS = { addons: [], uiMode: 'dark', aria2: { url: 'http://127.0.0.1:6800/jsonrpc', secret: SECRET, use: false }, localApi: { on: true, token: TOKEN, port: 4730 } };
const LEAKS = (s) => [SECRET, TOKEN, 'bob@example.com', '192.168.1.20', 'Users\\bob', '/home/alice', 'zzzz9999'].filter((x) => s.includes(x));
/** The members of a .zip: name → text (stored or deflated). */
function unzip(buf) {
  const out = {}; let end = buf.length - 22; while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  const n = buf.readUInt16LE(end + 10); let at = buf.readUInt32LE(end + 16);
  for (let i = 0; i < n; i++) {
    const method = buf.readUInt16LE(at + 10); const csize = buf.readUInt32LE(at + 20); const nlen = buf.readUInt16LE(at + 28); const xlen = buf.readUInt16LE(at + 30); const clen = buf.readUInt16LE(at + 32); const off = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nlen); const lnl = buf.readUInt16LE(off + 26); const lxl = buf.readUInt16LE(off + 28);
    const data = buf.subarray(off + 30 + lnl + lxl, off + 30 + lnl + lxl + csize); out[name] = (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8');
    at += 46 + nlen + xlen + clen;
  }
  return out;
}
(async () => {
  const web = serve().listen(0); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const shot = async (p, name) => { if (SHOTS) await p.waitForTimeout(600); if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
  const ctxOf = async (kind, lang = 'en', desk = null) => {
    const ctx = await br.newContext(kind === 'phone' ? { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2, acceptDownloads: true } : { viewport: { width: 1258, height: 800 }, deviceScaleFactor: 2, acceptDownloads: true });
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.fulfill({ status: 404 }));
    await ctx.addInitScript(({ lang, settings, desk }) => {
      localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify(settings)); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.firstrun.done', '1');
      window.__opened = []; window.open = (u) => { window.__opened.push(String(u)); return null; };
      if (desk) { const crash = desk.crash; window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'windows', arch: 'x64', ready: async () => ({}), list: async () => [], onTasks: (cb) => { cb([]); return () => {}; }, defaultDir: async () => 'C:\\d', lastCrash: async () => crash, openExternal: async (u) => { window.__opened.push(String(u)); } }, { get: (t, k) => (k in t ? t[k] : k === 'then' || ['saveText', 'saveBytes', 'mpvLog', 'titleBar', 'filesJob', 'onFilesJob'].includes(k) ? undefined : async () => undefined) }); }
    }, { lang, settings: SETTINGS, desk });
    const p = await ctx.newPage(); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message)); return { ctx, p };
  };
  const toAbout = async (p) => { await p.goto(`${base}#/settings`); await p.waitForSelector('[data-act="report-problem"]', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(300); };
  const say = (p) => p.evaluate(() => {
    console.error('rpc failed S3cr3tValue99 for bob@example.com at 192.168.1.20 in C:\\Users\\bob\\Videos\\a.mkv token=zzzz9999 /home/alice');
    console.warn('slow answer from the engine'); console.warn('slow answer from the engine');
  });

  // ---- the phone: the form, its link, its files, its errors scrubbed ----
  {
    const { ctx, p } = await ctxOf('phone');
    await toAbout(p); await p.waitForTimeout(800); await say(p);
    await p.evaluate(() => document.querySelector('[data-act="report-problem"]').click()); await p.waitForSelector('.sheet .bug-rep');
    const form = await p.evaluate(() => {
      const sh = document.querySelector('.sheet'); const tall = (e) => e.getBoundingClientRect().height;
      const taps = [...sh.querySelectorAll('.bug-rep .segmented button, .bug-rep input:not([type=file]):not([type=checkbox]), .bug-rep textarea, .bug-rep [data-act], .sheet-actions .btn, .bug-rep details summary, .bug-rep .switch-row')].filter((e) => e.getClientRects().length);
      const cols = [...sh.querySelectorAll('*')].flatMap((e) => [getComputedStyle(e).color, getComputedStyle(e).backgroundColor]);
      return { sev: [...sh.querySelectorAll('[role=radiogroup] [role=radio]')].map((b) => b.dataset.sev), pressed: sh.querySelector('[role=radio][aria-checked=true]')?.dataset.sev, boxes: [...sh.querySelectorAll('input[type=checkbox]')].filter((i) => i.getAttribute('role') !== 'switch').length, switches: sh.querySelectorAll('input[role=switch]').length, small: taps.filter((e) => tall(e) < 47.5).map((e) => `${e.tagName}.${e.className}:${tall(e)}`), cols };
    });
    const warm = (c) => { const m = /rgba?\((\d+), (\d+), (\d+)/.exec(c); if (!m) return false; const [r, g, b] = [+m[1], +m[2], +m[3]]; return r > 180 && g > 90 && g < 215 && b < 90 && r - b > 120; };
    ok('the form: four severities as buttons («Something is broken» chosen), a switch for the errors, no check box', form.sev.join() === 'minor,annoying,broken,crash' && form.pressed === 'broken' && form.switches === 1 && !form.boxes, form);
    ok('the form on a phone: every control at least 48 px tall; nothing yellow, amber or orange', !form.small.length && !form.cols.filter(warm).length, { small: form.small, warm: form.cols.filter(warm) });
    await shot(p, 'bugreport-phone-en');
    // (Nothing opened without its one line.)
    await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(200);
    ok('«Open on GitHub» without a summary: nothing opened, the form stays', (await p.evaluate(() => window.__opened.length)) === 0 && !!(await p.$('.sheet .bug-rep')));
    await p.fill('.sheet [data-name="summary"]', 'Downloads stop at 99%');
    await p.fill('.sheet [data-name="what"]', 'The bar stops at 99% and stays there. '.repeat(600));
    await p.fill('.sheet [data-name="steps"]', '1. Add a link\n2. Wait');
    await p.click('.sheet [data-sev="crash"]');
    await p.setInputFiles('.sheet .bug-rep input[type=file]', [{ name: 'screen-1.png', mimeType: 'image/png', buffer: Buffer.from('x') }, { name: 'log.txt', mimeType: 'text/plain', buffer: Buffer.from('y') }]);
    await p.waitForTimeout(150);
    const chips = await p.$$eval('.sheet .bug-file', (c) => c.map((x) => x.textContent));
    ok('the files chosen listed by name, each removable', chips.join() === 'screen-1.png,log.txt', chips);
    await p.click('.sheet .bug-file:nth-child(2) .icon-btn');
    await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(300);
    const urls = await p.evaluate(() => window.__opened); const u = urls[0] ?? ''; const q = new URL(u || 'http://x/').searchParams; const body = q.get('body') ?? '';
    ok('one new-issue link, on GitHub, no longer than 7000 characters', urls.length === 1 && /^https:\/\/github\.com\/[^/]+\/[^/]+\/issues\/new\?/.test(u) && u.length <= 7000, { n: urls.length, len: u.length, head: u.slice(0, 120) });
    ok('the title and the severity; the long text trimmed with a note, the steps, the details and the newest errors kept', q.get('title') === '[Bug]: Downloads stop at 99%' && body.includes('**Severity:** The app closes') && body.includes('### Steps to reproduce\n\n1. Add a link') && /stays there\.?[^\n]*…\n\n_\(trimmed to fit a GitHub link\)_/.test(body) && /\*\*Kurokawa Tools:\*\*/.test(body) && /warn slow answer/.test(body), body.slice(-900));
    // (A short report, so the errors at its end stay in the link.)
    await p.evaluate(() => document.querySelector('[data-act="report-problem"]').click()); await p.waitForSelector('.sheet .bug-rep');
    await p.fill('.sheet [data-name="summary"]', 'Short one'); await p.setInputFiles('.sheet .bug-rep input[type=file]', [{ name: 'screen-1.png', mimeType: 'image/png', buffer: Buffer.from('x') }]);
    await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(300);
    const b2 = new URL((await p.evaluate(() => window.__opened))[1]).searchParams.get('body');
    ok('the files named for the user to drag in; the app\'s version and platform', /Drag these files into this issue: `screen-1\.png`/.test(b2) && /\*\*Kurokawa Tools:\*\* \d+\.\d+/.test(b2) && /\*\*Platform:\*\* web/.test(b2), b2.slice(0, 600));
    ok('the last errors in it: the console\'s error and its warning (once), scrubbed', /Recent errors/.test(b2) && /console rpc failed ••• for <email> at <ip> in …\\a\.mkv token=•••/.test(b2) && (b2.match(/warn slow answer from the engine/g) || []).length === 1 && !LEAKS(b2).length, { leaks: LEAKS(b2), tail: b2.slice(-700) });
    // (The errors switched off: none.)
    await p.evaluate(() => document.querySelector('[data-act="report-problem"]').click()); await p.waitForSelector('.sheet .bug-rep');
    await p.fill('.sheet [data-name="summary"]', 'No errors please'); await p.click('.sheet .bug-rep [data-name="errors"]'); await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(300);
    const b3 = new URL((await p.evaluate(() => window.__opened))[2]).searchParams.get('body');
    ok('«Include the last errors» off: no errors in the issue', !/Recent errors/.test(b3) && !/rpc failed/.test(b3), b3.slice(-300));

    // ---- the diagnostics .zip from the flight recorder ----
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Flight recorder/.test(b.textContent)).click()); await p.waitForSelector('.sheet .recorder-log');
    await shot(p, 'recorder-phone-en');
    const [dl] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('.sheet [data-act="diag"]')]);
    const file = path.join(os.tmpdir(), `kt-diag-${process.pid}.zip`); await dl.saveAs(file); const z = unzip(fs.readFileSync(file)); fs.rmSync(file, { force: true });
    const names = Object.keys(z);
    ok('the .zip: named by its date; system info, settings, events, errors, the player\'s log, the crash', /^kurokawa-tools-diagnostics-\d{8}-\d{4}\.zip$/.test(dl.suggestedFilename()) && names.join() === 'system-info.txt,settings.json,events.txt,errors.txt,mpv.log,app-crash.txt', { name: dl.suggestedFilename(), names });
    ok('its files: the app and the device; the settings without their secrets; the events with the console\'s error', /^Kurokawa Tools \d/.test(z['system-info.txt']) && /download engine:/.test(z['system-info.txt']) && /"secret": "•••"/.test(z['settings.json']) && /"token": "•••"/.test(z['settings.json']) && /rpc failed/.test(z['events.txt']) && /rpc failed/.test(z['errors.txt']) && /No crash report recorded/.test(z['app-crash.txt']) && /No player log yet/.test(z['mpv.log']), { sys: z['system-info.txt'], set: (z['settings.json'] || '').slice(0, 300) });
    const all = Object.values(z).join('\n');
    ok('nothing in the .zip leaks a secret, an email, an address or a user name', !LEAKS(all).length, LEAKS(all));
    ok('phone: no page errors', !p.errs.length, p.errs); await ctx.close();
  }

  // ---- a page that failed: «Report this», filled with the failure ----
  {
    const { ctx, p } = await ctxOf('phone');
    await ctx.route(/chunk-task-[A-Z0-9]+\.js$/, (r) => r.abort());
    await p.goto(`${base}#/`); await p.waitForTimeout(1200); await p.evaluate(() => { location.hash = '#/task/abc'; });
    await p.waitForSelector('.kt-report-this', { timeout: 15000 }).catch(() => undefined);
    const has = await p.evaluate(() => { const b = document.querySelector('.kt-report-this'); return b ? { text: b.textContent, h: b.getBoundingClientRect().height } : null; });
    ok('the failed page offers «Report this», 48 px tall at least', has?.text === 'Report this' && has.h >= 47.5, has);
    await shot(p, 'failed-page-phone-en');
    await p.click('.kt-report-this'); await p.waitForSelector('.sheet .bug-rep');
    const sum = await p.$eval('.sheet [data-name="summary"]', (i) => i.value);
    await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(300);
    const b = new URL((await p.evaluate(() => window.__opened))[0]).searchParams.get('body');
    ok('the form filled with the failure: its message, its detail and the screen', sum.length > 5 && /### Technical detail/.test(b) && b.includes('**Screen:** `#/task/abc`') && b.includes(sum.slice(0, 20)), { sum, b: b.slice(0, 700) });
    await ctx.close();
  }

  // ---- Arabic: the form right to left ----
  {
    const { ctx, p } = await ctxOf('phone', 'ar');
    await toAbout(p); await p.evaluate(() => document.querySelector('[data-act="report-problem"]').click()); await p.waitForSelector('.sheet .bug-rep');
    const r = await p.evaluate(() => { const sh = document.querySelector('.sheet .bug-rep'); return { rtl: getComputedStyle(sh).direction === 'rtl', title: document.querySelector('.sheet h2, .sheet .sheet-title')?.textContent, sev: document.querySelector('[data-sev="broken"]').textContent }; });
    ok('Arabic: the form right to left, in Arabic', r.rtl && r.sev === 'شيء لا يعمل', r);
    await shot(p, 'bugreport-phone-ar'); ok('Arabic: no page errors', !p.errs.length, p.errs); await ctx.close();
  }

  // ---- a computer: the last crash from the shell ----
  {
    const crash = { text: 'Rust panic in Kurokawa Tools 0.27.5 on windows\nmessage: index out of bounds (thread main)\nat: C:\\Users\\bob\\src\\engine.rs:10:5\nbacktrace:\n0: kurokawa_tools::engine::run', unclean: true };
    const { ctx, p } = await ctxOf('pc', 'en', { crash });
    await p.goto(`${base}#/`); await p.waitForSelector('.crash-card', { timeout: 15000 }).catch(() => undefined); await p.waitForTimeout(400);
    const r = await p.evaluate(() => ({ text: document.querySelector('.crash-card .crash-text')?.textContent ?? '', kept: localStorage.getItem('kt.lastCrash') ?? '' }));
    ok('PC: the last crash\'s card, its report scrubbed (no user name) and kept for the diagnostics', /index out of bounds/.test(r.text) && /…\\engine\.rs:10:5/.test(r.text) && !/bob/.test(r.text + r.kept) && /index out of bounds/.test(r.kept), r);
    await shot(p, 'crash-card-pc-en');
    await p.click('.crash-card [data-act="crash-send"]'); await p.waitForSelector('.sheet .bug-rep');
    const sev = await p.$eval('.sheet [role=radio][aria-checked=true]', (b) => b.dataset.sev);
    await p.waitForTimeout(300); await shot(p, 'bugreport-pc-en');
    await p.click('.sheet [data-act="open"]'); await p.waitForTimeout(300);
    const b = new URL((await p.evaluate(() => window.__opened))[0]).searchParams.get('body');
    ok('PC: «Report on GitHub» opens the form as a crash, the report in it', sev === 'crash' && /The app closes/.test(b) && /index out of bounds/.test(b) && /\*\*Platform:\*\* desktop \(windows x64\)/.test(b), b.slice(0, 500));
    ok('PC: no page errors', !p.errs.length, p.errs); await ctx.close();
  }
  {
    const { ctx, p } = await ctxOf('pc', 'en', { crash: { text: null, unclean: true } });
    await p.goto(`${base}#/settings`); await p.waitForTimeout(2500);
    const card = !!(await p.$('.crash-card'));
    await p.evaluate(() => [...document.querySelectorAll('button')].find((b) => /Flight recorder/.test(b.textContent))?.click()); await p.waitForSelector('.sheet .recorder-log', { timeout: 8000 }).catch(() => undefined);
    const log = await p.$eval('.sheet .recorder-log', (e) => e.textContent).catch(() => '');
    ok('PC: a run that only ended uncleanly: no card, a line in the flight recorder', !card && /did not close normally/.test(log), { card, log: log.slice(-300) });
    await shot(p, 'recorder-pc-en'); await ctx.close();
  }
  await br.close(); web.close();
  console.log(fails ? `${fails} FAILED` : 'all ok'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
