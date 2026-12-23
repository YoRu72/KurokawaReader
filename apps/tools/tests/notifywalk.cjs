// node tests/notifywalk.cjs [en|ar] [--shots <dir>] : the app's notices walked in the app (dist/), with made-up works and
// stand-ins for the phone's plugin and the computer's shell (nothing real is told, nothing leaves this machine):
//   Settings → Updates and notifications (phone, computer, browser): a switch for each kind, once a day and the quiet hours with their
//   times, names hidden, the phone's own part (while the app is closed, on the lock screen, the phone's settings), the
//   permission asked for only when something is switched on, a refusal said once with the way to the phone's settings;
//   the list of notices: what was told, its buttons, seen once opened, one cleared, all cleared and brought back;
//   what the phone found while closed is taken over and not told again; a button pressed there leads to the work, and Back
//   from it to the new chapters; in the browser the list of works found is one notice, not one each.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./homefix.cjs'); const DC = require('./dialogcheck.cjs'); const A = require('./uiaudit.cjs');
const args = process.argv.slice(2), at = args.indexOf('--shots'), SHOTS = at >= 0 ? args[at + 1] : null; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const LANGS = args.includes('en') ? ['en'] : args.includes('ar') ? ['ar'] : ['en', 'ar'];
let fails = 0, passes = 0; const ok = (name, c, x) => { if (c) passes++; else fails++; console.log((c ? 'ok   ' : 'FAIL ') + name + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); };
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1500000).unref();
const shot = async (p, name, sel) => { if (!SHOTS) return; if (sel) await p.locator(sel).first().evaluate((e) => e.scrollIntoView({ block: 'start' })); await p.waitForTimeout(700); await p.screenshot({ path: path.join(SHOTS, `${name}.png`) }); };
const idOf = (() => { const m = { exports: {} }; new Function('module', 'exports', require('esbuild').buildSync({ entryPoints: [path.join(__dirname, '../src/notify/rules.ts')], bundle: true, write: false, format: 'cjs', logLevel: 'silent' }).outputFiles[0].text)(m, m.exports); return m.exports.idOf; })();
const NOW = Date.now(), HOUR = 36e5, DAY = 864e5;
const WORK = { key: 'al:1', ids: { al: 1 }, titles: [{ text: 'Lantern Street', kind: 'main', from: 'al', lang: 'en' }], authors: [], format: 'manga', origin: 'ja', status: 'ongoing', genres: [], tags: [], rating: 'safe', sourceRefs: [], at: NOW };
const note = (kind, key, title, o = {}) => ({ id: idOf(kind, 'p1', key), p: 'p1', st: 'shown', at: NOW - HOUR, ...(o.rec ?? {}), n: { kind, key, title, open: '/', ...o.n } });

/** The phone's plugin: `__sys` is what stands in the system, `__log` every call. */
const PHONE = (o) => {
  window.__log = []; window.__sys = {}; window.__may = !!o.may; const on = {}; window.__fire = (ev, d) => (on[ev] ?? []).forEach((f) => f(d)); window.__take = o.take ?? {}; window.__found = o.found ?? [];
  const say = (k, v) => { window.__log.push([k, JSON.parse(JSON.stringify(v ?? null))]); };
  const api = {
    list: async () => ({ tasks: [] }), addListener: (ev, f) => { (on[ev] ??= []).push(f); return { remove() {} }; },
    noteState: async () => ({ granted: window.__may, blocked: o.blocked ?? [] }), notifyAccess: async (x) => { say('ask', x); if (x?.ask && o.yes) window.__may = true; return { granted: window.__may }; },
    noteShow: async (b) => { say('show', b); for (const n of b.notes) window.__sys[n.id] = n; if (b.sum) window.__sys[b.sum.id] = b.sum; }, noteGone: async (x) => { say('gone', x); for (const id of x.ids) delete window.__sys[id]; }, noteWords: async (x) => say('words', x), noteLater: async (x) => say('later', x), noteSettings: async (x) => say('settings', x),
    noteTake: async () => { const r = window.__take; window.__take = {}; return r; }, lookPlan: async (x) => say('plan', x), lookTake: async () => { const f = window.__found; window.__found = []; return { found: f, last: o.last }; }, lookState: async () => ({ last: o.last, manga: !!o.manga }),
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => ({})) }), App: { addListener: () => ({ remove() {} }), minimizeApp: () => {}, exitApp: () => {} } } };
};
const WEB = () => { window.__notes = []; window.__asked = 0; class N { constructor(t, o) { window.__notes.push({ t, b: o?.body, tag: o?.tag }); setTimeout(() => this.onshow?.(), 0); } close() { this.onclose?.(); } } N.permission = 'default'; N.requestPermission = async () => { window.__asked++; N.permission = 'granted'; return 'granted'; }; window.Notification = N; };
/** The computer's shell: `__shown` each batch handed over, `__words` the last words, `__press` a button pressed out there. */
const DESK = (o) => {
  window.__shown = []; window.__gone = []; window.__words = null; window.__front = !!o.front; const on = []; window.__press = (x) => on.forEach((f) => f(x)); Document.prototype.hasFocus = () => window.__front; const copy = (x) => JSON.parse(JSON.stringify(x));
  const notes = { show: async (b) => { window.__shown.push(copy(b)); }, gone: async (ids) => { window.__gone.push(...ids); }, words: async (w) => { window.__words = copy(w); }, take: async () => [], onAct: (f) => { on.push(f); return () => {}; } };
  window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'win32', notes, ready: async () => ({}), list: async () => [], on: () => () => {}, onTasks: () => () => {} }, { get: (t, k) => (k in t ? t[k] : k === 'then' ? undefined : async () => undefined) });
  if (o.film) addEventListener('DOMContentLoaded', () => { const d = document.createElement('div'); d.className = 'kt-player'; d.id = 'film'; d.hidden = true; document.body.append(d); });
};
const SWITCH = (id) => `#notifications .switch-row[data-id="${id}"] input`;
const seed = (recs) => { if (!localStorage.getItem('kt.tmp.notes')) localStorage.setItem('kt.tmp.notes', JSON.stringify(recs)); };

(async () => {
  const web = F.serve(); await new Promise((r) => (web.listening ? r() : web.on('listening', r))); const base = `http://127.0.0.1:${web.address().port}/`, br = await chromium.launch();
  const page = async (o, init, arg) => { const { ctx, p } = await F.open(br, { ...o, settings: { uiMode: 'dark', addons: ['manga', 'anime', 'tv'], ...(o.settings ?? {}) } }); await ctx.addInitScript(init, arg); if (o.recs) await ctx.addInitScript(seed, o.recs); return { ctx, p }; };
  const settings = async (p) => { await p.goto(`${base}#/settings/notifications`); await p.waitForSelector('#notifications .nt-rows .notify-test'); await p.waitForTimeout(600); };
  for (const lang of LANGS) {
    const AR = lang === 'ar', RECS = [
      note('chapters', 'al:1', AR ? 'شارع الفوانيس' : 'Lantern Street', { n: { open: '/manga/work/al%3A1', items: [12, 13, 14].map((n) => ({ k: `n:${n}`, n, d: { w: 'al:1', k: `n:${n}`, n, l: 'en', s: '101', u: `/c/${n}`, f: NOW, c: WORK } })), acts: [{ id: 'read' }, { id: 'markRead' }, { id: 'download' }, { id: 'later' }], pic: 'https://img.example/poster/1.png' } }),
      note('episodes', 'anime:900001', 'Paper Comets', { rec: { at: NOW - 3 * HOUR }, n: { open: '/anime/900001', items: [{ k: '1:8', n: 8, s: 1, t: '8' }], acts: [{ id: 'play' }, { id: 'download' }, { id: 'later' }], pic: 'https://img.example/poster/2.png' } }),
      note('failed', 'g7', AR ? 'فشل تنزيل' : 'A download failed', { rec: { at: NOW - 5 * HOUR }, n: { text: 'Harbour lights.mkv · 404', acts: [{ id: 'again', arg: 'g7' }] } }),
      note('lists', 'anilist', 'AniList', { rec: { at: NOW - DAY, st: 'seen' }, n: { open: '/settings/sync', text: AR ? 'لم تصل ثلاثة تغييرات.' : 'Three changes did not get there.' } })];
    // ---- the phone
    for (const w of [412, 360]) {
      const tag = `${lang} phone${w}`; const { ctx, p } = await page({ w, h: 915, dpr: 2, lang, recs: RECS }, PHONE, { may: false, yes: false, last: NOW - 3 * HOUR, blocked: [] }); await settings(p);
      ok(`${tag}: nothing asked by opening the settings`, !(await p.evaluate(() => window.__log.some(([k, v]) => k === 'ask' && v?.ask))));
      const rows = await p.$$eval('#notifications .nt-rows .switch-row', (l) => l.map((x) => ({ id: x.dataset.id, on: x.querySelector('input').checked, role: x.querySelector('input').getAttribute('role'), h: x.getBoundingClientRect().height })));
      ok(`${tag}: a switch for each kind and choice, 48px`, ['chapters', 'episodes', 'done', 'failed', 'site', 'lists', 'app', 'digest', 'quiet', 'hide', 'lock', 'closed'].every((x) => rows.some((r) => r.id === x)) && rows.every((r) => r.role === 'switch' && r.h >= 47), rows);
      ok(`${tag}: what the app looks for by itself: a row each, one button of 48px`, await p.$$eval('#notifications .ck-row', (l) => l.length >= 1 && l.every((r) => { const b = r.querySelector('.ck-go').getBoundingClientRect(), t = r.getBoundingClientRect(); return b.height >= 47 && b.width >= 47 && t.height < 110; })));
      ok(`${tag}: not allowed: said on top with the way to the phone's settings`, await p.$eval('#notifications .nt-no .nt-allow', (b) => b.getBoundingClientRect().height >= 40));
      ok(`${tag}: when the phone looked last by itself, and what it cannot`, /3|٣/.test(await p.$eval('#notifications [data-id=closed] small', (x) => x.textContent)), await p.$eval('#notifications [data-id=closed]', (x) => x.textContent));
      await shot(p, `settings-phone${w}-${lang}`, '#notifications');
      await p.click(SWITCH('app')); await p.waitForTimeout(300); ok(`${tag}: switched off: nothing asked`, !(await p.evaluate(() => window.__log.some(([k, v]) => k === 'ask' && v?.ask)))); await p.click(SWITCH('app'));
      await p.waitForFunction(() => window.__log.some(([k, v]) => k === 'ask' && v?.ask), null, { timeout: 15000 }); await p.waitForSelector('.toast', { timeout: 20000 });
      ok(`${tag}: switched on: asked now; refused: said once with a button`, (await p.$$('.toast button')).length >= 1); await shot(p, `refused-phone${w}-${lang}`);
      await p.click(SWITCH('quiet')); await p.waitForSelector('#notifications [data-id=quietFrom]'); await p.click(SWITCH('digest')); await p.waitForSelector('#notifications [data-id=digestAt]');
      await p.fill('#notifications [data-id=quietFrom]', '22:30'); await p.waitForTimeout(400); const prefs = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.notify')));
      ok(`${tag}: the quiet hours and the day's time are kept`, prefs.quiet.on && prefs.quiet.from === 1350 && prefs.digest.on, prefs);
      ok(`${tag}: the phone is told the words and choices`, await p.evaluate(() => { const w = window.__log.filter(([k]) => k === 'words').at(-1)?.[1]; return !!w && w.quiet.from === 1350 && w.digest.on && w.names.chapters.length > 3 && w.words.digits.length === 10; }));
      await p.click(SWITCH('hide')); await p.waitForTimeout(300); ok(`${tag}: names hidden everywhere: the lock screen's own switch is not needed`, (await p.$$(SWITCH('lock'))).length === 0); await p.click(SWITCH('hide')); await p.waitForTimeout(300);
      const bad = await A.run(p, { pc: false, rtl: AR, scope: '#notifications', kinds: ['overflow-label', 'off-screen', 'contrast', 'tiny-text', 'missing-label', 'empty-icon', 'row-misaligned'] }); ok(`${tag}: nothing cut, off the screen or too small`, !bad.length, bad.slice(0, 5));
      ok(`${tag}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)); await shot(p, `choices-phone${w}-${lang}`, SWITCH('digest'));
      // the list of notices
      await p.waitForSelector('.toast', { state: 'detached', timeout: 15000 }); const bell = await p.$eval('#notifications .nt-list .alerts-badge', (x) => x.textContent).catch(() => ''); ok(`${tag}: its row counts what was not looked at`, /3|٣/.test(bell), bell); ok(`${tag}: a dot on «≡»`, (await p.$$('.bottom-nav .nav-more .nl-dot')).length === 1);
      await p.click('#notifications .nt-list'); await p.waitForSelector('.nl-sheet .nl-item'); await p.waitForTimeout(500);
      const items = await p.$$eval('.nl-sheet .nl-item', (l) => l.map((x) => ({ id: x.dataset.id, told: x.classList.contains('new'), text: x.querySelector('.nl-line').textContent.replace(/[\u2068\u2069]/g, ''), acts: [...x.querySelectorAll('.nl-acts .btn')].map((b) => [b.dataset.act, b.getBoundingClientRect().height]) })));
      ok(`${tag}: what was told: the numbers in words, the buttons, the new ones marked`, items.length === 4 && /12–14|١٢–١٤/.test(items[0].text) && items[0].acts.map((a) => a[0]).join() === 'read,markRead,download' && items.every((i) => i.acts.every((a) => a[1] >= 47)) && items[0].told && !items[3].told, items);
      await DC.surface(p, ok, tag, '.nl-sheet', 'the list', { wait: 700 }); await shot(p, `bell-phone${w}-${lang}`);
      const bad2 = await A.run(p, { pc: false, rtl: AR, scope: '.nl-sheet', kinds: ['overflow-label', 'off-screen', 'contrast', 'tiny-text', 'missing-label', 'empty-icon'] }); ok(`${tag}: the list: nothing cut or off the screen`, !bad2.length, bad2.slice(0, 5));
      ok(`${tag}: looked at: seen`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tmp.notes')).every((r) => r.st === 'seen')));
      ok(`${tag}: looked at: no dot any more`, (await p.$$('.bottom-nav .nl-dot')).length === 0);
      await p.click('.nl-item >> nth=3 >> .icon-btn'); await p.waitForFunction(() => document.querySelectorAll('.nl-item').length === 3); ok(`${tag}: one cleared`, await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tmp.notes')).filter((r) => r.x).length === 1));
      await p.click('.nl-all'); await p.waitForSelector('.nl-none'); ok(`${tag}: all cleared: said so in the list`, (await p.$$('.nl-item')).length === 0); await p.locator('.toast .toast-act').last().click(); await p.waitForFunction(() => document.querySelectorAll('.nl-item').length === 3); ok(`${tag}: … and brought back`, true);
      await p.click('.nl-item .nl-open'); await p.waitForTimeout(900); ok(`${tag}: a tap opens the work`, /#\/manga\/work\/al/.test(p.url()), p.url()); ok(`${tag}: no error on the page`, !p.errs.length, p.errs); await ctx.close();
    }
    // ---- a notice pressed while the app was closed, and what the phone found by itself
    { const tag = `${lang} from closed`, found = [{ id: 'episodes.x', kind: 'episodes', key: 'anime:900001', at: NOW - 2 * HOUR, title: 'Paper Comets', open: '/anime/900001', items: [{ k: '1:9', n: 9, s: 1 }] }];
      const first = await page({ w: 412, h: 915, dpr: 1, lang, recs: [RECS[0]] }, PHONE, { may: true, take: { taps: [{ id: RECS[0].id, act: 'open', at: NOW }] } }); await first.p.goto(base); await first.p.waitForFunction(() => /manga\/work/.test(location.hash), null, { timeout: 20000 }).catch(() => undefined); ok(`${tag}: the notice's tap opens the work`, /#\/manga\/work\/al/.test(first.p.url()), first.p.url());
      await first.p.goBack(); await first.p.waitForTimeout(700); ok(`${tag}: Back from it is the new chapters, not out of the app`, /#\/manga\/updates/.test(first.p.url()), first.p.url()); await first.ctx.close();
      found.push({ ...found[0], id: idOf('episodes', 'p1', 'anime:900001') });
      const { ctx, p } = await page({ w: 412, h: 915, dpr: 1, lang }, PHONE, { may: true, found }); await p.goto(base); await p.waitForFunction(() => localStorage.getItem('kt.tmp.notes'), null, { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(1500); const l = await p.evaluate(() => JSON.parse(localStorage.getItem('kt.tmp.notes') ?? '[]'));
      ok(`${tag}: what the phone found and told is in the list, not told again; one of another profile is left alone`, l.length === 1 && l[0].id === found[1].id && l[0].sys === 1 && !(await p.evaluate(() => window.__log.some(([k]) => k === 'show'))), l); ok(`${tag}: no error`, !p.errs.length, p.errs); await ctx.close(); }
    // ---- a computer with the shell
    { const tag = `${lang} computer`, { ctx, p } = await page({ pc: true, w: 1440, h: 900, dpr: 1, lang, recs: RECS }, DESK, { front: true }); await settings(p);
      ok(`${tag}: nothing to allow, no switches of the phone's, and it says that it looks from the tray`, (await p.$$('#notifications .nt-no, #notifications [data-id=closed], #notifications [data-id=lock], #notifications .nt-system')).length === 0 && (await p.$eval('#notifications .ck-when', (x) => x.hidden ? '' : x.textContent)).length > 5);
      await p.click(SWITCH('failed')); await p.waitForTimeout(400); const w = await p.evaluate(() => window.__words); ok(`${tag}: the shell has the words, the choices and the clock`, !!w && w.off.includes('failed') && typeof w.tz === 'number' && w.rtl === AR && !!w.words.folder && !!w.names.done, w); await p.click(SWITCH('failed'));
      const bad = await A.run(p, { pc: true, rtl: AR, scope: '#notifications', kinds: ['overflow-label', 'off-screen', 'contrast', 'tiny-text', 'missing-label', 'empty-icon', 'row-misaligned'] }); ok(`${tag}: nothing cut, off the screen or too small`, !bad.length, bad.slice(0, 5));
      await shot(p, `settings-shell-${lang}`, '#notifications [data-id=quiet]'); ok(`${tag}: no error on the page`, !p.errs.length, p.errs); await ctx.close(); }
    { const tag = `${lang} in the tray`, due = [{ ...RECS[0], st: 'due', at: NOW }, { ...RECS[1], st: 'due', at: NOW }]; const { ctx, p } = await page({ pc: true, w: 1440, h: 900, dpr: 1, lang, recs: due }, DESK, { front: false, film: true }); await p.goto(base); await p.waitForFunction(() => window.__words, null, { timeout: 20000 }).catch(() => undefined); await p.waitForTimeout(2500);
      ok(`${tag}: nothing while a film has the whole screen`, !(await p.evaluate(() => window.__shown.length)), await p.evaluate(() => window.__shown)); await p.evaluate(() => document.getElementById('film').remove());
      await p.waitForFunction(() => window.__shown.length >= 2, null, { timeout: 40000 }).catch(() => undefined); const b = await p.evaluate(() => window.__shown), ch = b.find((x) => x.kind === 'chapters')?.notes[0];
      ok(`${tag}: the film closed: told now, a kind each, the chapters' numbers and the buttons`, b.length === 2 && !!ch && /12–14|١٢–١٤/.test(ch.text) && ch.acts.map((x) => x.id).join() === 'read,markRead,download,later' && ch.acts.every((x) => x.label.length > 1), b);
      await p.evaluate((id) => window.__press({ id, act: 'open', at: Date.now() }), RECS[0].id); await p.waitForFunction(() => /manga\/work/.test(location.hash), null, { timeout: 20000 }).catch(() => undefined); ok(`${tag}: pressed: the work opens and its notice is taken away`, /#\/manga\/work\/al/.test(p.url()) && (await p.evaluate((id) => window.__gone.includes(id), RECS[0].id)), p.url());
      ok(`${tag}: no error on the page`, !p.errs.length, p.errs); await ctx.close(); }
    // ---- a browser
    for (const pc of [true, false]) {
      const tag = `${lang} ${pc ? 'browser pc' : 'browser phone'}`; const { ctx, p } = await page({ pc, w: pc ? 1440 : 412, h: pc ? 900 : 915, dpr: pc ? 1 : 2, lang, recs: RECS }, WEB); await settings(p);
      ok(`${tag}: no switches of the phone's`, (await p.$$('#notifications [data-id=closed], #notifications [data-id=lock], #notifications .nt-system')).length === 0); await shot(p, `settings-${pc ? 'pc' : 'web'}-${lang}`, '#notifications');
      await p.click('#notifications .notify-test'); await p.waitForTimeout(1200); const notes = await p.evaluate(() => window.__notes); ok(`${tag}: the test asks, then tells once`, notes.length === 1 && (await p.evaluate(() => window.__asked)) === 1, notes);
      const bad = await A.run(p, { pc, rtl: AR, scope: '#notifications', kinds: ['overflow-label', 'off-screen', 'contrast', 'tiny-text', 'missing-label', 'empty-icon', 'row-misaligned'] }); ok(`${tag}: nothing cut, off the screen or too small`, !bad.length, bad.slice(0, 5));
      if (pc) { await p.click('.rail-notices'); await p.waitForSelector('.nl-sheet.as-menu .nl-item'); await shot(p, `bell-pc-${lang}`); } ok(`${tag}: no error on the page`, !p.errs.length, p.errs); await ctx.close();
    }
  }
  await br.close(); web.close(); console.log(`\n${passes} passed, ${fails} failed`); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e.stack); process.exit(1); });
