// node tests/fontrows.cjs [en|ar] [--theme dark|light] [--shots <dir>] — Settings → Player (PL1), with fakes only:
//   · Subtitles: «Default subtitle font» shows the app's Uthman face (default) and its picker (searchable);
//   · a computer: «Font folder on this computer», «Fonts on this computer: N» from the installed fonts' index;
//     the Shortcuts group is there; a phone: «Font folder on this phone», no Shortcuts group;
//   · a phone's folder: chosen with the system picker (the tree's address kept — the persisted grant —, still there
//     after a reload), its fonts copied and read by name («Fonts found: N», the list sheet), a revoked grant said with
//     «Choose again», and «Forget»;
//   · Shortcuts (a computer): the search, a key pressed (an Arabic layout's event works), a conflict with «Swap»,
//     a system key refused, Reset per row, «Reset all shortcuts» with Undo.
const { chromium } = require('playwright'); const http = require('node:http'); const fs = require('node:fs'); const path = require('node:path');
const argv = process.argv.slice(2); const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : undefined; };
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const THEME = flag('--theme') || 'dark'; const SHOTS = flag('--shots');
const DIST = path.join(__dirname, '..', 'dist'); const FONT = path.join(__dirname, 'fixtures', 'Caladea-Bold.ttf');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ttf': 'font/ttf' };
const serve = () => http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  const f = p.startsWith('/font/') ? FONT : path.join(DIST, p); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res);
});
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 400))); if (!c) fails++; };
// (A computer's settings page: the shot of the group itself — its pane scrolls by its own means.)
const shot = async (p, name, sel) => { if (!SHOTS) return; await p.waitForTimeout(450); if (sel) await p.locator(sel).first().screenshot({ path: path.join(SHOTS, `${PFX}-${name}.png`) }); else await p.screenshot({ path: path.join(SHOTS, `${PFX}-${name}.png`) }); };
const PFX = (() => { const i = process.argv.indexOf('--prefix'); return i >= 0 ? process.argv[i + 1] : 'PL1'; })();
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 400000).unref();
// (BN1) The subtitle font picker: Bahij Nassim (absent here) titled in the interface's font, never a system fallback;
// its state one short line; the app's own Uthman a row of its own, in its real face, its short name; the list spaced
// from the search field.
async function pickerCheck(p, L) {
  await p.waitForSelector('.sheet .kt-fontlist [data-font="default"]'); await p.waitForFunction(() => document.querySelector('.sheet .kt-fontlist [data-font="KFGQPC Uthman Taha Naskh"] .sub-font-sample')?.dataset.face, null, { timeout: 8000 }).catch(() => undefined); await p.waitForTimeout(300);
  const r = await p.evaluate(() => {
    const list = document.querySelector('.sheet .kt-fontlist'); const probe = document.createElement('span'); probe.style.fontFamily = 'var(--font-ui)'; list.append(probe); const ui = getComputedStyle(probe).fontFamily; probe.remove();
    const row = (k) => list.querySelector(`[data-font="${k}"]`); const ff = (k) => (row(k) ? getComputedStyle(row(k).querySelector('.sub-font-sample')).fontFamily : null);
    const sub = row('default')?.querySelector('.src'); const lh = sub ? parseFloat(getComputedStyle(sub).lineHeight) || 24 : 0;
    return { ui, def: ff('default'), uth: ff('KFGQPC Uthman Taha Naskh'), uthText: row('KFGQPC Uthman Taha Naskh')?.textContent, defSub: sub?.textContent, lines: sub ? Math.round(sub.getBoundingClientRect().height / lh) : 0, state: row('default')?.dataset.state, tick: !!row('default')?.classList.contains('on'), gap: list.getBoundingClientRect().top - document.querySelector('.sheet input[type=search]').getBoundingClientRect().bottom };
  });
  ok(`${L} picker: Bahij Nassim absent → its title in the interface's font (${r.def})`, r.def === r.ui, r);
  ok(`${L} picker: Uthman Taha Naskh a row of its own, in its real face, its short name`, /^"?KFGQPC Uthman Taha Naskh"?,/.test(r.uth || '') && /Uthman Taha Naskh/.test(r.uthText || '') && !/KFGQPC/.test(r.uthText || ''), r);
  ok(`${L} picker: the default ticked, its state one short line saying Uthman is used («${r.defSub}»)`, r.tick && r.lines === 1 && /Uthman Taha Naskh/.test(r.defSub || '') && !/KFGQPC/.test(r.defSub || ''), r);
  ok(`${L} picker: the list spaced from the search field (${Math.round(r.gap)} px)`, r.gap >= 8, r.gap);
}

async function open(br, port, kind, lang) {
  const ctx = await br.newContext(kind === 'pc' ? { viewport: { width: 1280, height: 860 } } : { viewport: { width: 412, height: 900 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(([k, lang, theme, port]) => {
    const any = (o) => new Proxy(o, { get: (t, x) => (x in t ? t[x] : x === 'then' ? undefined : async () => ({})) });
    if (!sessionStorage.getItem('fr-init')) { sessionStorage.setItem('fr-init', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['player'], playerWith: 'app', lang, uiMode: theme })); }
    localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.firstrun', '1');
    const grant = () => localStorage.getItem('fake.grant') === '1';
    if (k === 'pc') window.kurokawaTools = any({ platform: 'desktop', available: true, os: 'win32', list: async () => [], onTasks: () => () => {},
      fontDirs: async () => ['C:\\Windows\\Fonts', 'C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\Fonts'],
      fontIndex: async () => [{ path: 'C:\\Windows\\Fonts\\a.ttf', size: 9, mtime: 1, families: ['Sample Sans'] }, { path: 'C:\\Windows\\Fonts\\b.ttf', size: 9, mtime: 1, families: ['Sample Serif'] }, { path: 'C:\\Users\\u\\AppData\\Local\\Microsoft\\Windows\\Fonts\\c.otf', size: 9, mtime: 1, families: ['Hand Naskh'] }] });
    else window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', PluginHeaders: [], Plugins: { KurokawaTools: any({
      addListener: async (ev, cb) => { if (ev === 'fontSync') window.__fsync = cb; return { remove: () => undefined }; }, list: async () => ({ tasks: [] }), mpvAvailable: async () => ({ available: false }),
      // (The system picker: a folder on the phone, its grant kept by Android — the fake keeps it in storage.)
      pickDir: async () => { localStorage.setItem('fake.grant', '1'); return { dir: '/storage/emulated/0/Fonts', uri: 'content://fake.tree/Fonts', name: 'Fonts', treeWritable: false }; },
      fontsSync: async (o) => { if (!grant()) throw new Error('noAccess'); window.__fsync?.({ id: o.id, done: 1, total: 1 }); return { dir: '/data/app/files/subfonts', files: [{ path: '/data/app/files/subfonts/Caladea-Bold.ttf', size: 1, mtime: 1 }], dropped: 0, droppedBytes: 0, archives: 2, name: 'Fonts' }; },
      fontsForget: async () => { localStorage.removeItem('fake.grant'); },
      listDir: async (o) => ({ entries: o.path === '/data/app/files/subfonts' ? [{ name: 'Caladea-Bold.ttf', path: '/data/app/files/subfonts/Caladea-Bold.ttf', dir: false, size: 1, mtime: 1 }] : [] }),
      localUrl: async () => ({ url: `http://127.0.0.1:${port}/font/x.ttf` }),
    }) } };
  }, [kind, lang, THEME, port]);
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
  const go = async () => { await p.goto(`http://127.0.0.1:${port}/#/settings/player`); await p.waitForSelector('#player .set-subs', { state: 'attached', timeout: 15000 }); await p.waitForTimeout(600); };
  const sub = async (id) => { const sec = await p.$(`.set-sub[data-sub="${id}"]`); if (!sec) return false; const open = await p.evaluate((id) => document.querySelector(`.set-sub[data-sub="${id}"]`).classList.contains('open'), id); if (!open) await p.evaluate((id) => document.querySelector(`.set-sub-head[data-sub="${id}"]`).click(), id); await p.waitForTimeout(300); return true; };
  await go(); p.tap = (sel) => p.evaluate((sel) => { const e = document.querySelector(sel); e.scrollIntoView({ block: 'center' }); e.click(); }, sel);
  return { ctx, p, errs, go, sub };
}

(async () => {
  const web = serve().listen(0); const port = web.address().port; const br = await chromium.launch();
  for (const lang of LANGS) {
    const T = (en, ar) => (lang === 'ar' ? ar : en);
    // ---- a computer
    { const { ctx, p, errs, sub } = await open(br, port, 'pc', lang); const L = `pc ${lang}:`;
      await sub('subtitles');
      const r = await p.evaluate(() => ({ title: document.querySelector('.kt-fontdir-title')?.textContent, def: document.querySelector('[data-row="subfont"]')?.textContent, text: document.querySelector('#player').textContent }));
      ok(`${L} «Font folder on this computer»`, r.title === T('Font folder on this computer', 'مجلد الخطوط على هذا الحاسوب'), r.title);
      ok(`${L} the default subtitle font is Bahij Nassim`, /Bahij Nassim/.test(r.def || ''), r.def);
      await p.waitForFunction((x) => document.querySelector('#player').textContent.includes(x), T('Fonts on this computer: 3', 'خطوط هذا الحاسوب، العدد: 3'), { timeout: 5000 }).catch(() => undefined);
      ok(`${L} «Fonts on this computer: 3» from both Windows font folders`, (await p.evaluate(() => document.querySelector('#player').textContent)).includes(T('Fonts on this computer: 3', 'خطوط هذا الحاسوب، العدد: 3')));
      await shot(p, `fonts-pc-${lang}`, '.set-sub[data-sub="subtitles"]');
      await p.tap('[data-row="subfont"]'); await p.waitForSelector('.sheet .kt-fontlist');
      ok(`${L} the default font's picker: the bundled face first, a search field`, await p.evaluate(() => !!document.querySelector('.sheet input[type=search]') && /Bahij Nassim/.test(document.querySelector('.sheet .kt-fontlist .dest-row')?.textContent || '')));
      await pickerCheck(p, L);
      await shot(p, `fonts-default-pc-${lang}`); await p.keyboard.press('Escape'); await p.waitForTimeout(250);
      // ---- Shortcuts
      // (KEYS1: Shortcuts is a section of its own on a computer, right after General — no longer a group of Player.)
      ok(`${L} the Shortcuts section is there`, await p.evaluate(() => { const b = document.querySelector(':is(.settings-nav, .kset-rail-nav) [data-sec="shortcuts"]'); b?.click(); return !!b; }));
      await p.waitForSelector('#shortcuts .kt-key-row');
      const row = (id) => `.kt-key-row[data-action="${id}"]`;
      await p.fill('.kt-keys-box input[type=search]', 'PrtSc'); await p.waitForTimeout(150);
      const shown = await p.evaluate(() => [...document.querySelectorAll('.kt-key-row')].map((r) => r.dataset.action));
      ok(`${L} search by key: PrtSc finds the picture actions`, shown.includes('savePicture') && shown.includes('shotSheet') && !shown.includes('mute'), shown);
      await p.fill('.kt-keys-box input[type=search]', ''); await p.waitForTimeout(150);
      await p.tap(`${row('savePicture')} .kt-key-chip[data-key="KeyS"]`); await p.waitForTimeout(100);
      ok(`${L} capture: «Press a key…»`, await p.evaluate(() => !!document.querySelector('.kt-key-chip.capturing')));
      // (An Arabic layout: «ة» on the M key — the physical key counts.)
      await p.evaluate(() => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ة', code: 'KeyM', bubbles: true })));
      await p.waitForSelector('.kt-key-row .kt-keys-conflict', { timeout: 3000 }).catch(() => undefined);
      const conf = await p.evaluate(() => ({ text: document.querySelector('.kt-key-row[data-action="savePicture"] .kt-keys-conflict')?.textContent, waits: !!document.querySelector('.kt-key-row[data-action="savePicture"] .kt-key-chip.capturing') }));
      ok(`${L} a conflict said in the row: «M is used for Mute», the key still asked for`, !!conf.text && /Mute|كتم/.test(conf.text) && conf.waits, conf);
      await shot(p, `shortcuts-conflict-pc-${lang}`);
      await p.tap('.kt-keys-conflict [data-act="swap"]'); await p.waitForTimeout(250);
      const sw = await p.evaluate(() => ({ save: [...document.querySelectorAll('.kt-key-row[data-action="savePicture"] .kt-key-chip[data-key]')].map((b) => b.dataset.key), mute: [...document.querySelectorAll('.kt-key-row[data-action="mute"] .kt-key-chip[data-key]')].map((b) => b.dataset.key), kept: localStorage.getItem('kt.player.keys') }));
      ok(`${L} swapped: S↔M, kept on this device`, sw.save[0] === 'KeyM' && sw.mute[0] === 'KeyS' && !!sw.kept, sw);
      await shot(p, `shortcuts-pc-${lang}`, '#shortcuts');
      // (PERF1: one clean two-column list — every row's keys end at the same x, Reset in a fixed cell, rows 40 px,
      // sticky group headers, mirrored in Arabic.)
      const lay = await p.evaluate(() => { const rtl = document.documentElement.dir === 'rtl'; const rows = [...document.querySelectorAll('.kt-keys .kt-key-row')];
        const ends = rows.map((r) => { const c = r.querySelector('.kt-key-chips').getBoundingClientRect(); return Math.round(rtl ? c.left : c.right); });
        const starts = rows.map((r) => { const g = r.querySelector('.grow').getBoundingClientRect(); return Math.round(rtl ? g.right : g.left); });
        const resets = rows.map((r) => Math.round(r.querySelector('.kt-key-reset').getBoundingClientRect().width));
        const hs = rows.map((r) => Math.round(r.getBoundingClientRect().height)); const lastAdd = rows.filter((r) => r.querySelector('.kt-key-chip.add')).every((r) => r.querySelector('.kt-key-chips').lastElementChild.classList.contains('add'));
        const grp = getComputedStyle(document.querySelector('.kt-keys-group')).position;
        return { rtl, ends: [...new Set(ends)], starts: [...new Set(starts)], resets: [...new Set(resets)], hmin: Math.min(...hs), hmax: Math.max(...hs), lastAdd, grp, chipEdgeOk: rtl ? ends[0] < starts[0] : ends[0] > starts[0] }; });
      ok(`${L} shortcuts: keys end in one column, names start in one, Reset cell fixed, «+» last`, lay.ends.length === 1 && lay.starts.length === 1 && lay.resets.length === 1 && lay.lastAdd && lay.chipEdgeOk, lay);
      ok(`${L} shortcuts: rows 40 px, group headers sticky`, lay.hmin >= 40 && lay.hmax <= 44 && lay.grp === 'sticky', lay);
      await p.tap(`${row('mute')} .kt-key-chip.add`); await p.keyboard.down('Control'); await p.keyboard.press('KeyW'); await p.keyboard.up('Control'); await p.waitForTimeout(200);
      ok(`${L} a system key refused with the reason`, await p.evaluate(() => /system|للنظام/.test(document.querySelector('.toast')?.textContent || '')));
      await p.tap(`${row('mute')} [data-act="reset"]`); await p.waitForTimeout(150);
      // (KEYS1: M was swapped to «Save picture»: Mute's default M is not taken back from it — no key does two things; Mute
      // is left without a key and the row says why.)
      ok(`${L} Reset one row: its default back, unless another action holds it (then flagged)`, await p.evaluate(() => { const r = document.querySelector('.kt-key-row[data-action="mute"]'); return !r.querySelector('.kt-key-chip[data-key]') && !!r.querySelector('.kt-keys-flag'); }));
      await p.tap('[data-act="reset-all"]'); await p.waitForTimeout(200);
      ok(`${L} Reset all: nothing kept`, await p.evaluate(() => !localStorage.getItem('kt.player.keys')));
      await p.evaluate(() => document.querySelector('.toast-act')?.click()); await p.waitForTimeout(250);
      ok(`${L} …and Undo brings them back`, await p.evaluate(() => /KeyS/.test(localStorage.getItem('kt.player.keys') || '')));
      ok(`${L} no page errors`, !errs.length, errs); await ctx.close(); }
    // ---- a phone
    { const { ctx, p, errs, go, sub } = await open(br, port, 'phone', lang); const L = `phone ${lang}:`;
      ok(`${L} no Shortcuts group on a phone`, await p.evaluate(() => { const s = document.querySelector('#shortcuts'); return !s || s.hidden; }));
      await sub('subtitles');
      ok(`${L} «Font folder on this phone», no computer's fonts row`, await p.evaluate(([a, b]) => document.querySelector('.kt-fontdir-title')?.textContent === a && !document.querySelector('#player').textContent.includes(b), [T('Font folder on this phone', 'مجلد الخطوط على هذا الهاتف'), T('Fonts on this computer', 'خطوط هذا الحاسوب')]));
      await p.tap('.kt-fontdir button'); // «Choose a folder»
      await p.waitForFunction(() => /Caladea|1/.test(document.querySelector('.kt-fontdir').textContent) && !!document.querySelector('.kt-fontdir-path'), null, { timeout: 8000 }).catch(() => undefined);
      const st = await p.evaluate(() => ({ text: document.querySelector('.kt-fontdir').textContent, s: JSON.parse(localStorage.getItem('kt.settings')) }));
      ok(`${L} chosen with the system picker: the tree kept, its copy read («Fonts found: 1»)`, st.s.playerFontsTree === 'content://fake.tree/Fonts' && st.s.playerFontsDir === '/data/app/files/subfonts' && st.text.includes(T('Fonts found: 1', 'الخطوط الموجودة، العدد: 1')), st);
      ok(`${L} archives said plainly (not read)`, st.text.includes(T('Archives are not read', 'لا تُقرأ الملفات المضغوطة')));
      await p.evaluate(() => document.querySelector('.kt-fontdir-group').scrollIntoView({ block: 'center' })); await shot(p, `fonts-phone-${lang}`);
      // (PERF1: one grid of equal-width tonal buttons in two columns; «Forget» a text button alone at the end.)
      const fg = await p.evaluate(() => { const bs = [...document.querySelectorAll('.kt-fontdir-grid > .btn')]; const r = bs.map((b) => b.getBoundingClientRect()); const f = document.querySelector('.kt-fontdir-forget .btn'); const fr = f?.getBoundingClientRect();
        return { n: bs.length, tonal: bs.every((b) => b.classList.contains('tonal')), widths: [...new Set(r.map((x) => Math.round(x.width)))], cols: [...new Set(r.map((x) => Math.round(x.left)))].length, hmin: Math.min(...r.map((x) => x.height)), forgetText: !!f && f.classList.contains('text'), forgetBelow: !!fr && fr.top >= Math.max(...r.map((x) => x.bottom)), forgetAlone: !!f && f.parentElement.children.length === 1 }; });
      ok(`${L} font folder actions: 6 equal-width tonal buttons (PLY2: «Copy details» added) in 2 columns (≥ 48 px), Forget alone below`, fg.n === 6 && fg.tonal && fg.widths.length === 1 && fg.cols === 2 && fg.hmin >= 48 && fg.forgetText && fg.forgetBelow && fg.forgetAlone, fg);
      await p.evaluate(() => [...document.querySelectorAll('.kt-fontdir button')].find((b) => /Found fonts|الخطوط الموجودة/.test(b.textContent))?.click()); await p.waitForSelector('.sheet .kt-fontlist');
      ok(`${L} the found fonts by their real names (name table), searchable`, await p.evaluate(() => /Caladea/.test(document.querySelector('.sheet .kt-fontlist').textContent) && !!document.querySelector('.sheet input[type=search]')));
      await shot(p, `fonts-found-phone-${lang}`); await p.keyboard.press('Escape'); await p.waitForTimeout(200);
      // (After a restart: still there.)
      await go(); await sub('subtitles'); await p.waitForTimeout(300);
      ok(`${L} remembered after a restart`, await p.evaluate((x) => document.querySelector('.kt-fontdir').textContent.includes(x), T('Fonts found: 1', 'الخطوط الموجودة، العدد: 1')));
      // (The grant taken away: Rescan says so, with «Choose again».)
      await p.evaluate(() => localStorage.removeItem('fake.grant'));
      await p.evaluate(() => [...document.querySelectorAll('.kt-fontdir button')].find((b) => /Rescan|Scan again|إعادة الفحص/.test(b.textContent))?.click()); await p.waitForTimeout(600);
      const na = await p.evaluate(() => document.querySelector('.kt-fontdir').textContent);
      ok(`${L} a revoked grant is said, with «Choose again»`, na.includes(T('The folder could not be read — choose it again', 'تعذّرت قراءة المجلد — اختره مرة أخرى')) && na.includes(T('Choose again', 'إعادة الاختيار')), na);
      await p.evaluate(() => [...document.querySelectorAll('.kt-fontdir button')].find((b) => /Forget|نسيان/.test(b.textContent))?.click()); await p.waitForTimeout(400);
      ok(`${L} Forget: no folder any more`, await p.evaluate(() => { const s = JSON.parse(localStorage.getItem('kt.settings')); return !s.playerFontsTree && !s.playerFontsDir; }));
      await sub('subtitles'); await p.tap('[data-row="subfont"]'); await pickerCheck(p, L);
      ok(`${L} no page errors`, !errs.length, errs); await ctx.close(); }
  }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
