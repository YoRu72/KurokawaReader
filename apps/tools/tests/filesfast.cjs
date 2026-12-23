// The Files page quick to show (phone 412×915, English and Arabic; a computer 1440×900): a folder seen before is there at
// once — no spinner — while it is read again behind; the answer changes only the rows that changed (the others stay the
// same elements), what is in sight stays where it is, the selection stays; back to the four thousandth item of a big
// folder without drawing the ones before it; a folder of more entries than one answer holds comes in parts; a place that
// cannot be read this time keeps its rows under a card with Try again; folder sizes from the file index, the ones that
// may still change marked «≈», sorted by them; its switch in the Files settings; small pictures by the address of their
// file, and as data where that file is gone.
// Shots go to the folder given as FF_SHOTS, if any. Run: NODE_PATH=$(npm root -g) node tests/filesfast.cjs
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const F = require('./filesphone-fixture.cjs'); const { K, P, SD } = F;
let fails = 0; const ok = (what, cond, x) => { console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!cond) fails++; };
const SHOTS = process.env.FF_SHOTS || ''; const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: path.join(SHOTS, name) }); };

/** Laid over the pretend phone: the index, a slow or failing listing, one that comes in parts, pictures with files. */
function extra({ K, P }) {
  const base = window.Capacitor.Plugins.KurokawaTools; const put = window.__put; const T = 1760000000000; const nap = (ms) => new Promise((r) => setTimeout(r, ms));
  for (const [d, m] of [['DCIM', 3], ['Documents', 40], ['Download', 1], ['Movies', 9], ['Pictures', 21], ['Recordings', 90], ['صور العائلة', 5], ['Lantern Grove — complete collection of episodes and fonts', 12]]) put(`${P}/${d}`, true, 0, T - m * 864e5);
  put(`${P}/خطاب التعيين النهائي (نسخة موقّعة).pdf`, false, 482113, T - 2e8); put(`${P}/walk by the river.mp4`, false, 734003200, T - 9e8); put(`${P}/notes.txt`, false, 1830, T - 1e7);
  for (let i = 0; i < 5000; i++) put(`${P}/Pictures/item ${String(i).padStart(4, '0')}.txt`, false, 100 + i);
  for (let i = 0; i < 14; i++) put(`${P}/DCIM/IMG_${2000 + i}.jpg`, false, 4e6 + i, T - i * 36e5);
  const sort = sessionStorage.getItem('ff.sort'); if (sort) localStorage.setItem('kt.files.prefs', JSON.stringify({ ...JSON.parse(localStorage.getItem('kt.files.prefs')), sort, desc: true }));
  const GB = 2 ** 30, MB = 2 ** 20; const sizes = { DCIM: [18.4 * GB, 6120, 14], Documents: [212 * MB, 340, 21], Download: [9.7 * GB, 812, 60], Movies: [41.2 * GB, 96, 11], Music: [3.1 * GB, 702, 88], Pictures: [1.9 * GB, 5000, 0], ReadOnly: [0, 0, 0], Recordings: [640 * MB, 51, 2], 'صور العائلة': [2.6 * GB, 930, 7], 'Lantern Grove — complete collection of episodes and fonts': [28.8 * GB, 130, 9] };
  for (const [d, n] of [['Documents', 9], ['Movies', 3], ['Music', 12], ['Recordings', 4], ['صور العائلة', 7], ['Lantern Grove — complete collection of episodes and fonts', 11]]) for (let i = 0; i < n; i++) put(`${P}/${d}/${i + 1}.bin`, false, 1e6);
  const c = window.__ff = { delay: 0, fail: false, sure: true, on: true, asked: [], thumbs: [], lists: [], sizes, gonePic: 'IMG_2003.jpg' };
  // (A small drawn picture as a file: its address is a blob of this page.)
  const pic = (n) => { const v = document.createElement('canvas'); v.width = v.height = 96; const g = v.getContext('2d'); const l = g.createLinearGradient(0, 0, 96, 96); l.addColorStop(0, `hsl(${(n * 47) % 360} 45% 62%)`); l.addColorStop(1, `hsl(${(n * 47 + 60) % 360} 50% 34%)`); g.fillStyle = l; g.fillRect(0, 0, 96, 96); g.fillStyle = 'rgb(255 255 255 / .75)'; g.beginPath(); g.arc(30 + (n % 4) * 9, 34, 9, 0, 7); g.fill(); g.fillStyle = 'rgb(0 0 0 / .28)'; g.beginPath(); g.moveTo(0, 96); g.lineTo(34, 52); g.lineTo(60, 80); g.lineTo(78, 60); g.lineTo(96, 84); g.lineTo(96, 96); g.fill(); return v; };
  const files = new Map();
  window.Capacitor.convertFileSrc = (p) => files.get(p) ?? 'http://127.0.0.1:9/gone.jpg';
  const over = {
    filesLive: async () => ({ jobs: Object.keys(JSON.parse(localStorage.getItem('kt.files.live') || '{}')).map((id) => ({ id })) }),
    filesList: async (o) => {
      c.lists.push(o.path); const wait = c.delay; if (wait) await nap(wait); if (c.fail) throw new Error('EIO'); const r = await base.filesList(o);
      if (o.path !== `${P}/Pictures` || !c.parts) return r;
      const from = o.skip || 0; await nap(from ? 150 : 0); return { ...r, entries: r.entries.slice(from, from + c.parts), truncated: from + c.parts < r.entries.length, next: from + c.parts };
    },
    filesIndex: async ({ what, args, on }) => {
      const a = JSON.parse(args || '{}'); c.asked.push(what === 'sizes' ? `sizes:${a.dir}` : what); if (what === 'set') c.on = on;
      if (!c.on) return { text: '{"off":"switch"}' };
      if (what === 'sizes') return { text: JSON.stringify(a.dir === P ? { known: true, sure: c.sure, total: { size: 1, files: 1, folders: 1 }, sizes: c.sizes } : { known: false }) };
      return { text: JSON.stringify({ open: true, busy: false, ready: true, files: 14000, folders: 210 }) };
    },
    filesThumb: async ({ path: p, px, file }) => {
      const name = p.split('/').pop(); if (!/\.jpg$/.test(name)) return { url: null }; const n = Number(/(\d+)\.jpg$/.exec(name)?.[1] ?? 1); c.thumbs.push(`${file ? 'file' : 'data'}:${name}`); const v = pic(n);
      if (!file) return { url: v.toDataURL('image/jpeg') }; const at = `/cache/kt-thumbs/${name}-${px}`; if (name !== c.gonePic) files.set(at, URL.createObjectURL(await new Promise((r) => v.toBlob(r, 'image/jpeg')))); return { path: at };
    },
  };
  window.Capacitor.Plugins.KurokawaTools = new Proxy(base, { get: (t, k) => (k in over ? over[k] : t[k]) });
}

async function phone(browser, port, z, lang) {
  const L = (s) => `[${lang}] ${s}`; const { page: p, errors } = await F.open(browser, { lang, z, dense: true }); await p.addInitScript(extra, { K, P });
  const go = (d) => p.evaluate((x) => { location.hash = `/files?p=${encodeURIComponent(x)}`; }, d); const row = (n) => `.files-row[data-p="${n}"]`;
  const inFolder = (d) => p.waitForSelector(`.files-view .files-row[data-p^="${d}/"]`); const sub = (n) => p.$eval(`${row(n)} small.src`, (e) => e.textContent).catch(() => null);
  const frames = (n = 2) => p.evaluate((k) => new Promise((r) => { const f = () => (k-- > 0 ? requestAnimationFrame(f) : r()); f(); }), n);
  await p.goto(`http://localhost:${port}/#/files?p=${encodeURIComponent(P)}`); await inFolder(P);

  // ---- the index's folder sizes, provisional first
  await p.evaluate(() => { window.__ff.sure = false; }); await go(K); await inFolder(K); await go(P); await inFolder(P);
  await p.waitForFunction((s) => /≈/.test(document.querySelector(s)?.textContent ?? ''), row(`${P}/DCIM`), { timeout: 5000 }).catch(() => undefined);
  ok(L('a folder\'s size from the index, «≈» while it may still change'), /≈/.test(await sub(`${P}/DCIM`)), await sub(`${P}/DCIM`));
  await shot(p, `sizes-looking-${lang}.png`);
  await p.evaluate(() => { window.__ff.sure = true; });
  await p.waitForFunction((s) => { const x = document.querySelector(s)?.textContent ?? ''; return x && !/≈/.test(x); }, `${row(`${P}/DCIM`)} small.src`, { timeout: 8000 }).catch(() => undefined);
  const dcim = await sub(`${P}/DCIM`); ok(L('… asked again, and plain once it is sure'), !/≈/.test(dcim) && /18|١٨/.test(dcim), dcim);
  await p.evaluate(() => sessionStorage.setItem('ff.sort', 'size')); await p.reload(); await inFolder(P);
  await p.waitForFunction((s) => document.querySelector('.files-row[data-p]')?.dataset.p === s, `${P}/Movies`, { timeout: 5000 }).catch(() => undefined);
  const order = await p.$$eval('.files-row[data-p]', (r) => r.slice(0, 4).map((x) => x.dataset.p.split('/').pop())); ok(L('sorted by size: the folders by what they hold'), order[0] === 'Movies' && /^Lantern/.test(order[1]) && order[2] === 'DCIM', order);
  ok(L('… and no «calculate all» asked for'), await p.$eval('.files-sizenote', (e) => e.hidden));
  await shot(p, `sizes-sorted-${lang}.png`);
  await p.evaluate(() => sessionStorage.removeItem('ff.sort')); await p.reload(); await inFolder(P);

  // ---- a folder seen before: at once, and read again behind
  await go(`${P}/Pictures`); await inFolder(`${P}/Pictures`); await go(P); await inFolder(P); await frames(4);
  await p.evaluate(() => { window.__ff.delay = 2000; window.__spin = 0; new MutationObserver(() => { if (document.querySelector('.files-view .files-list .spinner')) window.__spin++; }).observe(document.body, { childList: true, subtree: true }); });
  const t0 = Date.now(); await go(`${P}/Pictures`); await inFolder(`${P}/Pictures`); const ms = Date.now() - t0;
  ok(L(`seen before: its rows before the listing answers (${ms} ms; the listing takes 2000)`), ms < 1900); ok(L('… and no spinner between'), (await p.evaluate(() => window.__spin)) === 0);
  await p.waitForSelector('.files-list.reading', { timeout: 3000 }).then(() => ok(L('a slow answer: a line runs along the top'), true), () => ok(L('a slow answer: a line runs along the top'), false));
  await shot(p, `reading-${lang}.png`); await p.waitForFunction(() => !document.querySelector('.files-list.reading')); await p.evaluate(() => { window.__ff.delay = 0; });

  // ---- only what changed (a job this page did not start ends: the folder is read again)
  await p.evaluate(() => { const s = document.querySelector('.files-body'); (s.scrollHeight > s.clientHeight + 1 ? s : document.scrollingElement).scrollTop = 2500; }); await frames(4);
  const inSight = () => p.evaluate(() => { const top = Math.max(0, document.querySelector('.topbar').getBoundingClientRect().bottom); for (const x of document.querySelectorAll('.files-row[data-p]')) { const r = x.getBoundingClientRect(); if (r.top >= top) return { p: x.dataset.p, t: Math.round(r.top) }; } return null; });
  { const s = await inSight(); const box = await p.$eval(row(s.p), (e) => { const r = e.getBoundingClientRect(); return [r.x + 120, r.y + r.height / 2 + 200]; }); await p.mouse.move(...box); await p.mouse.down(); await p.waitForSelector('.files-row.picked', { timeout: 6000 }).catch(() => undefined); await p.mouse.up(); await frames(4); await shot(p, `picked-${lang}.png`); }
  const picked = await p.$eval('.files-row.picked', (e) => e.dataset.p).catch(() => null); const before = await inSight();
  await p.evaluate((d) => {
    for (const x of document.querySelectorAll('.files-row')) x.__was = true; const w = window; w.__tree.delete(`${d}/item 0002.txt`);
    w.__put(`${d}/item 0000a new.txt`, false, 5); w.__put(`${d}/item 0050.txt`, false, 999999, Date.now()); w.__put(`${d}/item 0050b.txt`, false, 6); w.__emit('files', { id: 'another', status: 'done', done: 1, total: 1, files: 1, failed: [] });
  }, `${P}/Pictures`);
  await p.waitForFunction((s) => !!document.querySelector(s), row(`${P}/Pictures/item 0050b.txt`), { timeout: 5000 }).catch(() => undefined); await frames(4);
  const after = await inSight(); ok(L('what is in sight stays where it is'), !!before && !!after && before.p === after.p && Math.abs(before.t - after.t) <= 2, { before, after });
  const kept = await p.evaluate((d) => { const at = (n) => document.querySelector(`.files-row[data-p="${d}/${n}"]`); return { same: !!at('item 0051.txt')?.__was && !!at('item 0049.txt')?.__was, changed: at('item 0050.txt')?.__was === undefined && /97[67]|٩٧[٦٧]/.test(at('item 0050.txt')?.textContent ?? ''), gone: !at('item 0002.txt'), added: !!at('item 0050b.txt') }; }, `${P}/Pictures`);
  ok(L('only the new and the changed rows are drawn'), kept.same && kept.changed && kept.gone && kept.added, kept); ok(L('what was chosen stays chosen'), !!picked && (await p.$eval('.files-row.picked', (e) => e.dataset.p).catch(() => null)) === picked, picked);
  if (picked) await p.evaluate(() => window.__back?.({ canGoBack: true })); await frames(3); // (the selection let go)

  // ---- deep in a big folder, and back
  const deep = await p.evaluate(async () => { const s = document.querySelector('.files-body'); const e = () => (s.scrollHeight > s.clientHeight + 1 ? s : document.scrollingElement); for (let i = 0; i < 80 && document.querySelector('.files-more-sentinel'); i++) { e().scrollTop = e().scrollHeight; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); } e().scrollTop = e().scrollHeight * 0.8; await new Promise((r) => setTimeout(r, 200)); return e().scrollTop; });
  const there = await inSight(); await go(P); await inFolder(P); await frames(4); const t1 = Date.now(); await go(`${P}/Pictures`); await p.waitForFunction((s) => !!document.querySelector(s), row(there.p), { timeout: 10000 }).catch(() => undefined); const back = Date.now() - t1; await frames(6);
  const now = await inSight(); const rows = await p.$$eval('.files-row', (r) => r.length);
  ok(L(`back at the ${Math.round(deep)} px it was left at (${back} ms), ${rows} rows in the page`), !!now && Math.abs(Number(/item (\d+)/.exec(now.p)[1]) - Number(/item (\d+)/.exec(there.p)[1])) <= 2 && rows < 900, { there, now, rows });

  // ---- in parts
  await p.evaluate(() => { window.__ff.parts = 2000; }); await p.reload(); await inFolder(P); await p.evaluate(() => { window.__ff.parts = 2000; }); await go(`${P}/Pictures`); await inFolder(`${P}/Pictures`);
  await p.waitForFunction(() => /5[,.٬]?001|٥[,.٬]?٠٠١/.test(document.querySelector('.files-sub')?.textContent ?? ''), null, { timeout: 8000 }).catch(() => undefined);
  const said = await p.$eval('.files-sub', (e) => e.textContent); ok(L('a very big folder comes in parts, whole at the end, nothing said of «the first»'), /5[,.٬]?00\d|٥[,.٬]?٠٠/.test(said) && !(await p.$('.toast')), said); await p.evaluate(() => { window.__ff.parts = 0; });

  // ---- not read this time
  await go(P); await inFolder(P); await frames(3); await p.evaluate(() => { window.__ff.fail = true; }); await go(`${P}/DCIM`); await p.waitForSelector('.files-state[data-state="failed"]');
  ok(L('never seen and not readable: a card with Try again, no «empty folder»'), !!(await p.$('.files-state .files-state-retry')) && !(await p.$('.files-empty'))); await shot(p, `failed-${lang}.png`);
  await go(P); await p.waitForSelector('.files-list > .files-state[data-state="failed"]'); ok(L('seen before and not readable now: its rows stay under the card'), !!(await p.$(row(`${P}/DCIM`)))); await shot(p, `failed-kept-${lang}.png`);
  await p.evaluate(() => { window.__ff.fail = false; }); await p.click('.files-state-retry'); await p.waitForFunction(() => !document.querySelector('.files-state')); ok(L('Try again: the card goes, the rows are there'), !!(await p.$(row(`${P}/DCIM`))));

  // ---- pictures by their file's address
  await go(`${P}/DCIM`); await inFolder(`${P}/DCIM`); await p.waitForFunction(() => document.querySelectorAll('.files-ic.has-img').length >= 8, null, { timeout: 8000 }).catch(() => undefined); await p.waitForFunction((s) => !!document.querySelector(s), `${row(`${P}/DCIM/IMG_2003.jpg`)} .files-ic.has-img`, { timeout: 5000 }).catch(() => undefined);
  const pics = await p.evaluate(() => ({ asked: window.__ff.thumbs, src: [...document.querySelectorAll('.files-ic img')].map((i) => `${i.closest('.files-row').dataset.p.split('/').pop()}:${i.src.slice(0, 5)}`) }));
  ok(L('small pictures by the address of their file'), pics.src.filter((x) => /blob:$/.test(x)).length >= 7, pics); ok(L('… one whose file is gone: asked for as data, once'), pics.src.includes('IMG_2003.jpg:data:') && pics.asked.filter((x) => x === 'data:IMG_2003.jpg').length === 1 && pics.asked.filter((x) => /^data/.test(x)).length === 1, pics);

  // ---- a job's row, found again after the page was ended meanwhile: how much, how fast, how long still
  await go(P); await inFolder(P); await p.evaluate(({ K, SD, lang }) => localStorage.setItem('kt.files.live', JSON.stringify({ 'job-9': { label: lang === 'ar' ? 'جارٍ النسخ' : 'Copying', kind: 'copy', what: 'episode 01.mkv, episode 02.mkv +10', from: K, to: `${SD}/Backup` } })), { K, SD, lang });
  await p.reload(); await inFolder(P); await p.waitForSelector('.files-job[data-id="job-9"]', { timeout: 5000 }).catch(() => undefined);
  await p.evaluate(() => window.__emit('files', { id: 'job-9', status: 'progress', done: 3.4 * 2 ** 30, total: 16.8 * 2 ** 30, files: 3, ofFiles: 12, name: 'Lantern Grove — complete collection of episodes and fonts — 04 (1920x1080 HEVC).mkv', speed: 41.6 * 2 ** 20, eta: 329 })); await frames(3);
  const meta = await p.$eval('.files-job-meta', (e) => ({ text: e.textContent, whole: e.scrollWidth <= e.clientWidth + 1 })).catch(() => null); ok(L('a job\'s row: the speed and the time left, not cut off'), !!meta && /3\/12|٣\/١٢/.test(meta.text) && /4[12]|٤[١٢]/.test(meta.text) && /5|٥/.test(meta.text) && meta.whole, meta);
  // (The row grew with what it says now, and the round button glides up over it: measured where it comes to rest.)
  await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => undefined))));
  const seen = await p.evaluate(() => { const j = document.querySelector('.files-job').getBoundingClientRect(); const x = document.querySelector('.files-job .icon-btn').getBoundingClientRect(); const f = document.querySelector('.files-fab').getBoundingClientRect(); const n = document.querySelector('.bottom-nav').getBoundingClientRect(); return { sight: j.top > 100 && j.bottom <= n.top + 1, free: f.bottom <= j.top + 1 || f.top >= j.bottom, cancel: Math.min(x.width, x.height), j: [j.top, j.bottom], f: [f.top, f.bottom], nav: n.top }; });
  ok(L('… in sight over a long folder, its Cancel 48 px and not under the round button'), seen.sight && seen.free && seen.cancel >= 47.5, seen); await shot(p, `job-${lang}.png`);
  await p.click('.files-jobs-btn').catch(() => undefined); await p.waitForSelector('.sheet', { timeout: 4000 }).catch(() => undefined); await p.evaluate(() => window.__emit('files', { id: 'job-9', status: 'progress', done: 3.5 * 2 ** 30, total: 16.8 * 2 ** 30, files: 3, ofFiles: 12, name: 'episode 04.mkv', speed: 41.6 * 2 ** 20, eta: 326 })); await p.waitForTimeout(350); await shot(p, `jobs-sheet-${lang}.png`); await p.keyboard.press('Escape'); await p.waitForFunction(() => !document.querySelector('.sheet')).catch(() => undefined);
  await p.evaluate(() => window.__emit('files', { id: 'job-9', status: 'done', done: 1, total: 1, files: 12, failed: [] })); await p.waitForFunction(() => !document.querySelector('.files-job')).catch(() => undefined);

  // ---- the switch
  await go(P); await inFolder(P); await p.evaluate(() => { const b = [...document.querySelectorAll('.files-view .topbar .topbar-actions button')].pop(); b.click(); }); await p.waitForSelector('.sheet'); await p.waitForTimeout(350);
  const words = await p.evaluate(async (l) => l, lang); const setting = { en: 'Files settings', ar: 'إعدادات' }[words]; await p.evaluate((w) => { const b = [...document.querySelectorAll('.sheet button')].find((x) => x.textContent.includes(w)); b?.click(); }, setting); 
  await p.waitForSelector('.files-index-row input', { timeout: 5000 }).catch(() => undefined); ok(L('the index\'s switch in the Files settings, on'), await p.$eval('.files-index-row input', (e) => e.checked).catch(() => false));
  await p.$eval('.files-index-row input', (e) => e.scrollIntoView({ block: 'center' })).catch(() => undefined); await p.waitForTimeout(300); await shot(p, `switch-${lang}.png`);
  await p.$eval('.files-index-row input', (e) => e.click()).catch(() => undefined); await p.waitForFunction(() => !window.__ff.on, null, { timeout: 3000 }).catch(() => undefined); await p.keyboard.press('Escape'); await p.waitForFunction((s) => !/18|١٨/.test(document.querySelector(s)?.textContent ?? '18'), `${row(`${P}/DCIM`)} small.src`, { timeout: 5000 }).catch(() => undefined);
  ok(L('switched off: the phone told so, the sizes gone from the rows'), (await p.evaluate(() => !window.__ff.on && window.__ff.asked.includes('set'))) && !/18|١٨/.test(await sub(`${P}/DCIM`)), await sub(`${P}/DCIM`));
  const errs = errors.filter((e) => !/favicon|ERR_|EIO/.test(e)); ok(L('no page errors'), !errs.length, errs); await p.close();
}

/** A computer (the Tauri shell over a pretend IPC): the details list with the folders' sizes. */
function tauri({ lang }) {
  localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['files'] })); localStorage.setItem('kt.files.prefs', JSON.stringify({ view: 'list', sort: 'name', desc: false, hidden: false, kind: 'all' }));
  const M = 1760000000000; const D = (n, d) => ({ name: n, path: `/home/u/${n}`, dir: true, size: 0, mtime: M - d * 864e5 }); const X = (n, s, d) => ({ name: n, path: `/home/u/${n}`, dir: false, size: s, mtime: M - d * 864e5 });
  const here = [D('Desktop', 1), D('Documents', 4), D('Downloads', 0), D('Music', 60), D('Videos', 9), D('مشاريع الترجمة', 3), X('budget 2026.xlsx', 88123, 2), X('letter.pdf', 482113, 5), X('river.mp4', 734003200, 12)]; const G = 2 ** 30;
  const sizes = { Desktop: [0.4 * G, 40, 3], Documents: [2.3 * G, 900, 77], Downloads: [31.6 * G, 410, 20], Music: [12.9 * G, 2210, 190], Videos: [208.4 * G, 512, 40], 'مشاريع الترجمة': [6.1 * G, 330, 24] }; window.__asked = []; window.__sure = true;
  const replies = { kt_state: () => ({ available: false, reason: '', os: 'linux', arch: 'x64' }), kt_list: () => [], kt_default_dir: () => '/home/u/Downloads', kt_roots: () => ({ roots: ['/home/u'] }), kt_home_dir: () => '/home/u', kt_list_dir: (a) => ({ exists: true, entries: a.p.replace(/\/+$/, '') === '/home/u' ? here.map((e) => ({ ...e })) : [] }),
    kt_files_roots: () => ({ allFiles: true, roots: [{ kind: 'home', path: '/home/u', name: 'u', readable: true, free: 90 * G, total: 480 * G }] }), kt_files_stat: (a) => ({ exists: true, name: '', path: a.o.path, dir: true, size: 0, mtime: 0, readable: true, writable: true }),
    kt_fsearch_ask: (a) => { window.__asked.push(a.o.what); return { text: JSON.stringify(a.o.what === 'sizes' ? { known: true, sure: window.__sure, total: {}, sizes } : { open: true, busy: false }) }; } };
  window.__TAURI__ = { core: { invoke: (c, a) => Promise.resolve(replies[c] ? replies[c](a || {}) : null) }, event: { listen: () => Promise.resolve(() => undefined) } }; window.__KT_BOOT__ = { os: 'linux', arch: 'x64' };
}
async function computer(browser, port, lang) {
  const L = (s) => `[${lang}-computer] ${s}`; const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, colorScheme: lang === 'en' ? 'dark' : 'light' }); const p = await ctx.newPage(); const errors = []; p.on('pageerror', (e) => errors.push(String(e))); await p.route(/api\.github\.com|raw\.githubusercontent\.com/, (r) => r.fulfill({ status: 404, body: '' }));
  await p.addInitScript(tauri, { lang }); await p.addInitScript(fs.readFileSync(path.join(__dirname, '..', 'desktop-tauri', 'bridge.js'), 'utf8')); await p.goto(`http://localhost:${port}/#/files?p=${encodeURIComponent('/home/u')}`); await p.waitForSelector('.d-row');
  const cell = (n) => p.$eval(`.d-row[data-p="/home/u/${n}"] .d-size`, (e) => e.textContent).catch(() => null); await p.waitForFunction(() => /208|٢٠٨/.test(document.querySelector('.d-row[data-p="/home/u/Videos"] .d-size')?.textContent ?? ''), null, { timeout: 5000 }).catch(() => undefined);
  ok(L('the Size column says what a folder holds'), /208|٢٠٨/.test(await cell('Videos')) && /GB|غ|جيجا/i.test(await cell('Videos')), await cell('Videos'));
  await p.locator('.pcx-head .pcx-hb').nth(1).click(); await p.waitForTimeout(200); const top = () => p.$$eval('.d-row', (r) => r.slice(0, 6).map((x) => x.dataset.p.split('/').pop())); let o = await top(); if (o[0] !== 'Videos') { await p.locator('.pcx-head .pcx-hb').nth(1).click(); await p.waitForTimeout(200); o = await top(); }
  ok(L('sorted by it'), o[0] === 'Videos' && o[1] === 'Downloads' && o[5] === 'Desktop', o); await shot(p, `computer-sizes-${lang}.png`);
  ok(L('no page errors'), !errors.length, errors); await ctx.close();
}

(async () => {
  const z = await F.zipListing(); const srv = await F.serve(); const port = srv.address().port; const browser = await chromium.launch();
  for (const lang of ['en', 'ar']) { await phone(browser, port, z, lang); await computer(browser, port, lang); }
  await browser.close(); srv.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
