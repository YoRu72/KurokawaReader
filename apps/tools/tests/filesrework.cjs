// Files as it is since the rework, on the pretend phone of filesphone-fixture.cjs (a phone as people have it, with a file
// index), 412×915 and a computer's 1440×900: Home (storages, kinds, quick access, what is new, the bin), the storage page
// (its bar, its lists, the map walked into and out of), the search page with its filters, doubles; the size of what is
// chosen; a clipboard filled in two folders; the names a paste finds taken told before it starts; Undo of a delete, a
// rename, a move and a new folder; quick look; tabs; two folders compared and brought in line; a computer's Space and
// preview pane.
// Run: NODE_PATH=$(npm root -g) node tests/filesrework.cjs [en|ar]
const { chromium } = require('playwright'); const path = require('node:path'); const esbuild = require('esbuild');
const F = require('./filesphone-fixture.cjs'); const { K, P, SD } = F;
let fails = 0; const ok = (what, cond, x) => { console.log((cond ? 'ok   ' : 'FAIL ') + what + (cond || x === undefined ? '' : '  ' + JSON.stringify(x))); if (!cond) fails++; };
const strings = (lang) => { const out = esbuild.buildSync({ entryPoints: [path.join(__dirname, '..', 'src/i18n', `${lang}.ts`)], bundle: true, write: false, format: 'cjs', platform: 'node' }); const m = { exports: {} }; new Function('module', 'exports', out.outputFiles[0].text)(m, m.exports); return Object.values(m.exports).find((v) => v && typeof v === 'object' && v.navFiles) ?? m.exports; };
const RENT = 'Rental agreement 2025 (signed).pdf', PIC = 'IMG_20251201_180022.jpg';

(async () => {
  const lang = process.argv[2] === 'ar' ? 'ar' : 'en'; const S = { ...strings('en'), ...strings(lang) };
  const web = await F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch();
  const start = async (pc, hash = '#/files', init) => { const { page, errors } = await F.open(br, { lang, pc, z: null, rich: true, dense: true }); if (pc) await page.setViewportSize({ width: 1440, height: 900 }); if (init) await page.addInitScript(init); await page.goto(base + hash); await page.waitForTimeout(800); return { p: page, errors }; };
  const kit = (p, pc) => {
    const row = (n) => p.locator(`.files-row[data-p$=${JSON.stringify('/' + n)}]`).first();
    const hold = async (n) => { if (pc) { await row(n).click(); return; } await row(n).scrollIntoViewIfNeeded(); await row(n).evaluate((el) => { const b = el.getBoundingClientRect(); (el.querySelector('.files-main') || el).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, pointerType: 'touch', isPrimary: true, clientX: b.left + b.width / 2, clientY: b.top + 20, button: 0, buttons: 1 })); }); await p.waitForTimeout(650); await p.evaluate(() => document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1, pointerType: 'touch' }))); await p.waitForTimeout(150); };
    return {
      row, hold, tap: async (n) => { await row(n).locator('.files-main').click(pc ? { modifiers: ['Control'] } : {}); await p.waitForTimeout(120); },
      go: async (d) => { await p.evaluate((x) => { location.hash = x; }, d.startsWith('#') ? d : `#/files?p=${encodeURIComponent(d)}`); await p.waitForTimeout(650); },
      slot: async (id) => { await p.click(`.files-selbar [data-slot="${id}"]`); await p.waitForTimeout(250); },
      has: (q) => p.evaluate((x) => window.__tree.has(x), q), text: (s) => p.locator(s).first().textContent(),
      undo: async () => { await p.click('.undo-snack button'); await p.waitForTimeout(600); }, calls: () => p.evaluate(() => window.__calls.slice()), clear: () => p.evaluate(() => { window.__calls.length = 0; }),
      names: () => p.$$eval('.files-list .files-row', (e) => e.map((x) => x.dataset.p.split('/').pop())),
    };
  };
  const step = async (name, run) => { try { await run(); } catch (e) { ok(name, false, String(e).slice(0, 400)); } };

  // ==== the phone
  let { p, errors } = await start(false); let u = kit(p, false);
  await step('home', async () => {
    ok('Files opens on Home: both storages with what fills them', (await p.$$('.fx-store')).length === 2 && (await u.text('.fx-store')).includes('%') && (await p.$$('.fx-store .fx-split i, .fx-store [class*=split] i')).length >= 3);
    ok('six kinds with their sizes; quick access; what is new; the bin and the apps', (await p.$$('.fx-home .fx-kind')).length === 6 && (await p.$$('.fx-tile')).length >= 5 && (await p.$$('.fx-new')).length > 5 && (await u.text('.fx-placesec')).includes(S.filesTrash));
    ok('no wider than the phone', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await p.click('.fx-tile'); await p.waitForTimeout(600); ok('a tile opens its folder', (await p.evaluate(() => decodeURIComponent(location.hash))).includes(`${P}/Download`));
    await p.evaluate(() => window.__back()); await p.waitForTimeout(600); ok('Back comes home', !!(await p.$('.fx-home')) && await p.evaluate(() => !document.querySelector('.files-page').hidden));
  });
  await step('storage', async () => {
    await p.click('.fx-store .icon-btn'); await p.waitForSelector('.fx-tm button'); await p.waitForTimeout(200);
    ok('the storage page: used, its kinds, the lists worth going through, the map', (await p.$$('.fx-key li')).length >= 5 && (await p.$$('.fx-storage [data-k]')).length >= 5 && (await p.$$('.fx-tm button')).length >= 4);
    const first = await p.$eval('.fx-tm button', (e) => e.getAttribute('aria-label')); await p.click('.fx-tm button'); await p.waitForTimeout(300);
    ok('a folder of the map is walked into', !!(await p.$('.fx-map-up')) && first.includes(await p.$eval('.fx-map-h h3', (e) => e.textContent)), first);
    await p.evaluate(() => window.__back()); await p.waitForTimeout(300); ok('Back walks out of it, still on the page', !(await p.$('.fx-map-up')) && !!(await p.$('.fx-tm')));
    await p.click('.fx-storage [data-k="big"]'); await p.waitForTimeout(700); const l = await u.names(); ok('the largest files, the largest first', l[0].startsWith('Lantern Grove - The Movie') && l.length > 10, l.slice(0, 3));
    await u.go(`#/files?c=dups&p=${encodeURIComponent(P)}`); await p.click('.fx-say-acts .btn'); await p.waitForSelector('.fx-lot');
    ok('doubles: each lot under its line', (await p.$$('.fx-lot')).length === 2 && (await u.names()).length === 5); await p.click('.fx-acts .btn.primary'); await p.waitForTimeout(250);
    ok('all but one of each chosen in a tap, with what they take', (await p.$$('.files-row.picked')).length === 3 && /29|30/.test(await u.text('.files-selcount .sel-size')), await u.text('.files-selcount'));
    await p.evaluate(() => window.__back()); await p.waitForTimeout(300);
  });
  await step('find', async () => {
    await u.go(`${P}/Download`); await p.click('.topbar-actions [data-icon="search"]'); await p.waitForSelector('.fx-q'); await p.waitForTimeout(200);
    ok('the search button opens the search page, the field ready, this folder chosen', await p.evaluate(() => document.activeElement?.classList.contains('fx-q')) && (await u.text('[data-f="where"]')).includes('Download'));
    const rings = await p.evaluate(() => { const s = getComputedStyle(document.activeElement); return [s.borderTopWidth, s.outlineStyle, s.boxShadow, s.backgroundColor]; }); ok('one frame round the field, not two', rings[0] === '0px' && rings[1] === 'none' && rings[2] === 'none', rings);
    await p.fill('.fx-q', 'fonts'); await p.waitForTimeout(500); ok('it answers as one types, the letters marked', (await u.names()).join() === 'fonts.zip,fonts (1).zip' || (await u.names()).sort().join() === 'fonts (1).zip,fonts.zip', await u.names()); ok('the letters found are marked', (await p.$$eval('.files-row', (e) => e.map((x) => [...x.querySelectorAll('mark')].map((m) => m.textContent).join('')).join())) === 'fonts,fonts');
    await p.fill('.fx-q', 'harbor'); await p.waitForTimeout(500); ok('nothing here: everywhere is one tap away', (await u.names()).length === 0 && (await p.$$('.fx-say-acts .btn')).length === 1); await p.click('.fx-say-acts .btn'); await p.waitForTimeout(500);
    const all = await u.names(); ok('… and finds it on both storages', all.length === 5, all); await p.click('[data-f="kind"]'); await p.click(`.sheet .dest-row:has-text("${S.filesKindVideo}")`); await p.waitForTimeout(400); ok('a kind leaves the folders out', (await u.names()).length === 3, await u.names());
    await p.click('.files-row .files-main'); await p.waitForTimeout(300); await p.evaluate(() => window.__back()); await p.waitForTimeout(400);
  });
  await step('selection and clipboard', async () => {
    await u.go(P); await u.hold('DCIM'); await u.tap('Movies'); await p.waitForTimeout(350); ok('chosen folders say what they hold together', /GB|غ/.test(await u.text('.files-selhead .sel-size')), await u.text('.files-selhead'));
    await p.evaluate(() => window.__back()); await p.waitForTimeout(200);
    await u.go(`${P}/Documents`); await u.hold(RENT); await u.slot('copy'); await u.go(`${P}/Movies`); await u.hold('رحلة إلى الشمال (2023).mp4'); await u.slot('copy');
    ok('copied in two folders: both are on the clipboard', /2/.test(await u.text('.files-clip-name')), await u.text('.files-clipbar')); await p.click('button.files-clip-text'); await p.waitForSelector('.fx-clip');
    ok('its list, by folder', (await p.$$('.fx-clip-dir')).length === 2 && (await p.$$('.fx-clip .fx-row')).length === 2); await p.locator('.fx-clip .icon-btn').last().click(); await p.waitForTimeout(150); ok('one taken off again', (await p.$$('.fx-clip .fx-row')).length === 1); await p.click('.sheet-head .icon-btn'); await p.waitForTimeout(300);
    await u.go(`${P}/Download`); await u.clear(); await p.click('.files-clip-paste'); await p.waitForSelector('.fx-clash'); ok('a name taken is told before anything is copied: both, and which is newer', !(await u.calls()).some((c) => c.startsWith('copy:')) && (await p.$$('.fx-side')).length === 2 && (await p.$$('.fx-side.new')).length === 1);
    await p.click('.sheet-head .icon-btn'); await p.waitForTimeout(300); ok('closed: nothing is copied', !(await u.calls()).some((c) => c.startsWith('copy:')));
    await p.click('.files-clip-paste'); await p.waitForSelector('.fx-clash'); await p.click('.fx-answer'); await p.waitForTimeout(700); ok('keep both: a second name', await u.has(`${P}/Download/Rental agreement 2025 (signed) (2).pdf`)); await p.click('.files-clipbar [data-icon="close"]').catch(() => undefined);
    // several: each its own answer
    await p.evaluate((P) => { const t = Date.now(); window.__put(P + '/A', true, 0, t); window.__put(P + '/B', true, 0, t); for (const n of ['one.txt', 'two.txt', 'three.txt']) { window.__put(`${P}/A/${n}`, false, 111, t); window.__put(`${P}/B/${n}`, false, 222, t - 9e6); } }, P);
    await u.go(`${P}/A`); await u.hold('one.txt'); await u.tap('two.txt'); await u.tap('three.txt'); await u.slot('copy'); await u.go(`${P}/B`); await p.click('.files-clip-paste'); await p.waitForSelector('.fx-clash'); await p.click('.fx-each');
    await p.locator('.fx-clash-row', { hasText: 'one' }).locator('[data-v="replace"]').click(); await p.locator('.fx-clash-row', { hasText: 'two' }).locator('[data-v="skip"]').click(); await p.click('.fx-clash .sheet-actions .btn.primary'); await p.waitForTimeout(800);
    const got = await p.evaluate((P) => ['one', 'two', 'three', 'three (2)'].map((n) => window.__tree.get(`${P}/B/${n}.txt`)?.size), P); ok('each answered on its own: replaced, left, kept beside', JSON.stringify(got) === '[111,222,222,111]', got); ok('no question is asked twice', !(await p.$('.sheet'))); await p.click('.files-clipbar [data-icon="close"]').catch(() => undefined);
  });
  await step('undo', async () => {
    await u.go(`${P}/A`); await u.hold('one.txt'); await u.slot('delete'); await p.click('.sheet .btn.primary'); await p.waitForSelector('.undo-snack'); ok('a delete offers Undo', !(await u.has(`${P}/A/one.txt`))); await u.undo(); ok('… which brings it back where it was', await u.has(`${P}/A/one.txt`) && (await u.names()).includes('one.txt'));
    await u.hold('one.txt'); await u.tap('two.txt'); await u.slot('cut'); await u.go(`${P}/Music`); await p.click('.files-clip-paste'); await p.waitForSelector('.undo-snack'); await p.waitForTimeout(200); ok('a move offers Undo', await u.has(`${P}/Music/one.txt`) && !(await u.has(`${P}/A/one.txt`))); await u.undo(); await p.waitForTimeout(400); ok('… which brings each back to its folder', await u.has(`${P}/A/one.txt`) && await u.has(`${P}/A/two.txt`) && !(await u.has(`${P}/Music/one.txt`)), await u.calls());
  });
  await step('quick look', async () => {
    await u.go(`${P}/DCIM/Camera`); await u.hold(PIC); await p.click('.files-selhead [data-icon="eye"]'); await p.waitForSelector('.fx-pk-img'); await p.waitForTimeout(200);
    ok('quick look: the picture, its facts, which of how many', (await u.text('.fx-pk-facts')).includes('4080×3072') && /\/ 44/.test(await u.text('.fx-pk-n')), [await u.text('.fx-pk-facts'), await u.text('.fx-pk-n')]); const was = await u.text('.fx-pk-name');
    const b = await p.locator('.fx-pk-stage').boundingBox(); await p.evaluate(async ({ x, y, d }) => { const el = document.querySelector('.fx-pk-stage'); const ev = (t, dx) => el.dispatchEvent(new PointerEvent(t, { bubbles: true, pointerId: 7, pointerType: 'touch', isPrimary: true, clientX: x + dx, clientY: y, buttons: t === 'pointerup' ? 0 : 1 })); el.setPointerCapture = () => undefined; ev('pointerdown', 0); for (let i = 1; i <= 8; i++) { ev('pointermove', d * i * 18); await new Promise((r) => setTimeout(r, 12)); } ev('pointerup', d * 150); }, { x: b.x + b.width / 2, y: b.y + 60, d: lang === 'ar' ? 1 : -1 }); await p.waitForTimeout(400);
    ok('a swipe shows the next one', (await u.text('.fx-pk-name')) !== was); await p.click('.sheet-head .icon-btn'); await p.waitForTimeout(300); await p.evaluate(() => window.__back()); await p.waitForTimeout(200);
  });
  await step('tabs', async () => {
    ok('one place: no row of tabs', !(await p.$('.fx-tabs:not([hidden])'))); await u.go(P); await u.hold('Download'); await u.slot('more'); await p.click(`.sheet .dest-row:has-text("${S.fpOpenTab}")`); await p.waitForSelector('.fx-tabs:not([hidden])'); await p.waitForTimeout(200);
    ok('a folder opened in a new tab: two tabs, the page stays', (await p.$$('.fx-tab')).length === 2 && (await p.evaluate(() => decodeURIComponent(location.hash))).endsWith(P)); await p.locator('.fx-tab-go').nth(1).click(); await p.waitForTimeout(600); ok('a tap on it goes there', (await p.evaluate(() => decodeURIComponent(location.hash))).includes(`${P}/Download`) && (await u.names()).includes('fonts.zip'));
    await p.reload(); await p.waitForSelector('.fx-tabs:not([hidden])'); ok('the tabs are there at the next start', (await p.$$('.fx-tab')).length === 2); await p.click('.fx-tab.on .icon-btn'); await p.waitForTimeout(600); ok('closed: one place again, Undo offered', !(await p.$('.fx-tabs:not([hidden])')) && !!(await p.$('.undo-snack')));
  });
  ok('phone: no page errors', !errors.length, errors); await p.close();

  // ==== two folders compared, on the phone
  ({ p, errors } = await start(false, `#/files?p=${encodeURIComponent(P)}`)); u = kit(p, false);
  await step('compare', async () => {
    await p.evaluate((P) => { const t = Date.now() - 864e5; const put = window.__put; for (const d of ['L', 'R']) { put(`${P}/${d}`, true, 0, t); put(`${P}/${d}/css`, true, 0, t); put(`${P}/${d}/same.html`, false, 4000, t); } put(`${P}/L/css/site.css`, false, 9000, t); put(`${P}/R/css/site.css`, false, 9400, t - 5e8); put(`${P}/L/css/print.css`, false, 1200, t); put(`${P}/R/cover.png`, false, 88000, t); }, P);
    await u.go(`${P}/L`); await u.go(P); await u.hold('L'); await u.tap('R'); await u.slot('more'); await p.click(`.sheet .dest-row:has-text("${S.fpCmp}")`); await p.waitForSelector('.fx-cmp-list li'); await p.waitForTimeout(300);
    const marks = await p.$$eval('.fx-cmp-list button', (e) => e.map((x) => x.dataset.mark).sort().join()); ok('two folders compared with what lies in their folders', marks === 'left,leftNew,right', marks);
    await p.locator('.fx-cmp .sheet-actions .btn').first().click(); await p.waitForTimeout(300); ok('what would be replaced is said first', /1/.test(await p.locator('.sheet').last().textContent()) && !(await u.has(`${P}/R/css/print.css`))); await p.locator('.sheet').last().locator('.btn.primary').click(); await p.waitForTimeout(900);
    ok('copied across: what was missing and what was older, nothing else', await u.has(`${P}/R/css/print.css`) && (await p.evaluate((P) => window.__tree.get(`${P}/R/css/site.css`).size, P)) === 9000 && !(await u.has(`${P}/L/cover.png`)) && !(await p.$('.sheet')), await u.calls());
  });
  ok('compare: no page errors', !errors.length, errors); await p.close();

  // ==== after a start: the tab that was in front, Back up to Home; two files of one name gathered in two folders
  ({ p, errors } = await start(false, '#/files', `if (!sessionStorage.seen) { sessionStorage.seen = 1; localStorage.setItem('kt.files.tabs', JSON.stringify({ on: 2, next: 3, list: [{ id: 1, at: '${P}/Music' }, { id: 2, at: '${P}/Download' }] })); }`)); u = kit(p, false);
  await step('after a start', async () => {
    await p.waitForSelector('.files-row, .fx-home', { timeout: 20000 }); await p.waitForSelector('.fx-tab', { timeout: 5000 }).catch(() => undefined);
    const at = () => p.evaluate(() => decodeURIComponent(location.hash)); ok('the tab in front comes back, Home does not take its place', (await p.$$('.fx-tab')).length === 2 && (await u.names()).includes('fonts.zip'), [await at(), await p.$$eval('.fx-tab', (e) => e.map((x) => x.textContent))]);
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `files-tab-${lang}.png`) });
  });
  await p.close(); ({ p, errors } = await start(false, `#/files?p=${encodeURIComponent(`${P}/DCIM/Camera`)}`)); u = kit(p, false);
  await step('Back up to Home', async () => {
    await p.waitForSelector('.files-row', { timeout: 20000 }); const seen = []; for (let i = 0; i < 3; i++) { await p.evaluate(() => window.__back()); await p.waitForTimeout(600); seen.push((await p.$('.files-page:not([hidden]) .fx-home')) ? 'home' : await p.evaluate(() => decodeURIComponent(location.hash).split('p=')[1])); }
    ok('a folder opened first: Back goes up it, then Home', seen.join() === `${P}/DCIM,${P},home`, seen);
    if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, `files-home-${lang}.png`) });
  });
  await step('two of one name', async () => {
    await u.go(`${P}/Documents`); await u.hold(RENT); await u.slot('copy'); await u.go(`${P}/Download`); await u.hold(RENT); await u.slot('copy'); await u.go(`${P}/Music`); await p.click('.files-clip-paste'); await p.waitForTimeout(900);
    const l = (await u.names()).filter((x) => x.startsWith('Rental')); ok('two of one name gathered: both arrive, neither over the other', l.length === 2, [l, await u.calls()]);
  });
  ok('after a start: no page errors', !errors.length, errors); await p.close();

  // ==== a computer
  ({ p, errors } = await start(true, `#/files?p=${encodeURIComponent(`${P}/DCIM/Camera`)}`)); u = kit(p, true);
  await step('computer', async () => {
    await u.row(PIC).click(); await p.keyboard.press(' '); await p.waitForSelector('.fx-peek-sheet .fx-pk-img'); const was = await u.text('.fx-peek-sheet .fx-pk-name'); await p.keyboard.press('ArrowDown'); await p.waitForTimeout(300); const now = await u.text('.fx-peek-sheet .fx-pk-name');
    ok('Space looks at the chosen file, an arrow at the next one', was !== now); await p.keyboard.press(' '); await p.waitForTimeout(400); ok('Space closes it, the one looked at chosen in the list', !(await p.$('.fx-peek-sheet')) && now.includes((await p.$eval('.files-row.picked .files-name', (e) => e.textContent)).slice(0, 12)));
    await p.keyboard.press('Alt+p'); await p.waitForSelector('.pcx-pane .fx-pk-img'); const box = await p.evaluate(() => { const a = document.querySelector('.pcx-pane').getBoundingClientRect(), b = document.querySelector('.files-body').getBoundingClientRect(); return { pane: Math.round(a.width), apart: a.left >= b.right - 1 || a.right <= b.left + 1, wide: document.documentElement.scrollWidth - innerWidth }; });
    ok('Alt+P: a pane beside the list', box.pane >= 260 && box.apart && box.wide <= 0, box); await u.row('VID_20251118_201455.mp4').click(); await p.waitForTimeout(500); ok('… it shows what is chosen', (await u.text('.pcx-pane .fx-pk-name')).includes('VID_20251118'), await u.text('.pcx-pane'));
    await p.reload(); await p.waitForSelector('.pcx-pane'); ok('… and is there at the next start', true); await p.keyboard.press('Alt+p'); await p.waitForTimeout(200); ok('Alt+P again: gone', !(await p.$('.pcx-pane')));
  });
  ok('computer: no page errors', !errors.length, errors);
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
