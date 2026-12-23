// node tests/mangafilter.cjs [en|ar] [--shots <dir>]: the filters of a manga search (views/manga/filterPanel.ts) over the
// made-up engine, on a phone (a full page) and on a computer (a panel beside the results that change with each click).
// Wanted, left out, off; all or any; a tag found by its name in another language; an artist wanted and one left out; what
// is always left out; the 18+ switch; a saved search; reset; the live number; the link form; keys, Back, right click.
const { chromium } = require('playwright'); const path = require('node:path'); const fs = require('node:fs');
const A = require('./uiaudit.cjs'); const { inject } = require('./helpers/mangaFake.cjs'); const { serve } = require('./helpers/mangaFilterServe.cjs');
const LANG = process.argv.includes('ar') ? 'ar' : 'en'; const SHOTS = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : ''; if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 500))); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (Invented works beside the engine's own: a tag under its Spanish name, one person as author and as artist.)
const MORE = `{ const list = [{ url: '/x/1', name: 'Chapter 1', number: 1, at: 1 }]; window.__ktMangaEngine.WORKS['101'].push(
  { url: '/m/salt', title: 'Salt Road', author: 'Ilya Marsh', artist: 'Noor Zaman', genres: ['Fantasy', 'Adventure'], status: 'Ongoing', list },
  { url: '/m/dragons', title: 'Paper Dragons', author: 'Noor Zaman', artist: 'Noor Zaman', genres: ['Fantasy', 'Harem'], status: 'Completed', list },
  { url: '/m/iron', title: 'Iron Monsoon', author: 'Tobias Renn', artist: 'Tobias Renn', genres: ['Action', 'Artes Marciales'], status: 'Ongoing', list },
  { url: '/m/kitchen', title: 'Cloud Kitchen', author: 'Ilya Marsh', artist: 'Tobias Renn', genres: ['Comedy', 'Martial Arts'], status: 'Hiatus', list }); }`;

(async () => {
  const web = await serve(); const br = await chromium.launch();
  for (const pc of [false, true]) {
    const tag = `${pc ? 'computer' : 'phone'} ${LANG}`;
    const ctx = await br.newContext(pc ? { viewport: { width: 1440, height: 900 } } : { viewport: { width: 412, height: 915 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    const net = { names: [] };
    await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => {
      const q = r.request(); const u = q.url(); const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' }; if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: cors });
      const json = (b) => r.fulfill({ status: 200, headers: cors, contentType: 'application/json', body: JSON.stringify(b) }); net.names.push(u);
      if (/graphql\.anilist/.test(u)) return json({ data: { Page: { staff: [{ id: 1, name: { full: 'Noor Zaman', native: 'نور زمان', alternative: ['ZAMAN Noor'] }, primaryOccupations: ['Mangaka'] }, { id: 2, name: { full: 'Noor Voice', native: null, alternative: [] }, primaryOccupations: ['Voice Actor'] }] } } });
      if (/mangadex\.org\/author/.test(u)) return json({ data: [{ id: 'a1', attributes: { name: 'ZAMAN Noor' } }, { id: 'a2', attributes: { name: 'Noor Tamsin' } }] });
      if (/mangadex\.org\/group/.test(u)) return json({ data: [{ id: 'g1', attributes: { name: 'Harbor Scans' } }] });
      return r.fulfill({ status: 404, headers: cors, body: '' });
    });
    await ctx.addInitScript(inject()); await ctx.addInitScript(MORE); await ctx.addInitScript((l) => localStorage.setItem('kr.lang', l), LANG);
    const p = await ctx.newPage(); p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', (e) => errs.push(e.message));
    const until = (fn, arg, ms = 8000) => p.waitForFunction(fn, arg, { timeout: ms }).then(() => true, () => false);
    const chip = (id, g) => `${g ? `[data-g="${g}"]` : '.mf-body'} .mf-chip[data-id="${id}"]`;
    const state = (id, g) => p.$eval(chip(id, g), (b) => (b.classList.contains('yes') ? 'yes' : b.classList.contains('no') ? 'no' : '')).catch(() => null);
    const number = async () => { await until(() => !document.querySelector('.mf-show').classList.contains('busy')); const s = (await p.textContent('.mf-show')).replace(/[^\d]/g, ''); return s ? Number(s) : 0; };
    const link = () => p.evaluate((pc) => (pc ? window.__mf.link() : null), pc); const tap = (id, g) => p.click(chip(id, g));
    const strip = () => p.$$eval(pc ? '.rv .mf-chosen .mf-chip' : '.mf .mf-chosen .mf-chip', (l) => l.map((b) => `${b.classList.contains('yes') ? '+' : '-'}${b.dataset.id}`)).then((l) => l.join(' '));
    const shot = async (n) => { if (SHOTS) { await sleep(250); await p.screenshot({ path: path.join(SHOTS, `t-${pc ? 'pc' : 'phone'}-${LANG}-${n}.png`) }); } };
    const audit = async (n) => { const bad = await A.run(p, { pc, rtl: LANG === 'ar', scope: '.mf', kinds: A.KINDS.filter((k) => k !== 'dead-area') }); ok(`${tag}: ${n}: sizes, contrast, cut labels, mirroring`, !bad.length, bad.slice(0, 6)); };
    await p.goto(`${web.base}/#${pc ? 'pc' : 'phone'}`); await p.waitForFunction(() => document.documentElement.dataset.ready === '1');
    // (A question is its link and what is always left out: when that list changes, the same link is a new question.)
    await p.evaluate(() => { const { asked, Q } = window.__mf; asked.push = (l) => Array.prototype.push.call(asked, `${l} | ${JSON.stringify(Q.leftOut())}`); });

    // ---------- opened ----------
    await p.click('.rv-filter'); await p.waitForSelector('.mf-type .mf-chip'); const all = await number();
    ok(`${tag}: ${pc ? 'a panel beside the results' : 'a page over everything'}`, await p.evaluate((pc) => { const r = document.querySelector('.mf').getBoundingClientRect(); const m = document.querySelector('.rv main').getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl'; return pc ? Math.abs(r.width - 452) < 2 && (rtl ? r.right <= m.left + 1 : r.left >= m.right - 1) && r.height === innerHeight : r.width === innerWidth && r.height === innerHeight && document.querySelector('.rv').inert; }, pc));
    ok(`${tag}: the number of works on the button, none for adults among them`, all === 10, all);
    ok(`${tag}: the chips of closed groups are not made`, await p.evaluate(() => ['more', 'always'].every((g) => !document.querySelector(`#mf-${g}`).children.length && document.querySelector(`#mf-${g}`).hidden) && document.querySelectorAll('.mf-chip').length < 280), await p.$$eval('.mf-chip', (l) => l.length));
    // ---------- types and formats ----------
    const ids = (g) => p.$$eval(`[data-g="${g}"] .mf-chip`, (l) => l.map((b) => b.dataset.id)); const TYPES = ['manga', 'manhwa', 'manhua', 'comic', 'european', 'latin', 'indonesian', 'thai', 'vietnamese', 'arabic', 'rest'];
    ok(`${tag}: the field for a tag comes first, in sight`, await p.evaluate(() => { const f = document.querySelector('.mf-body').firstElementChild; return f.matches('.mf-find') && f.getBoundingClientRect().bottom < innerHeight / 3; }));
    ok(`${tag}: a chip for each type, «Other» last`, (await ids('type')).join() === TYPES.map((x) => `type:${x}`).join(), await ids('type'));
    ok(`${tag}: the formats stand open right under them, all of them`, await p.evaluate(() => { const f = document.querySelector('[data-g="format"]'); return f.previousElementSibling.dataset.g === 'type' && f.querySelector('.mf-gh').getAttribute('aria-expanded') === 'true' && f.getBoundingClientRect().top < innerHeight; }) && (await ids('format')).sort().join() === ['4-koma', 'adaptation', 'anthology', 'award-winning', 'doujinshi', 'fan-colored', 'full-color', 'long-strip', 'official-colored', 'oneshot', 'self-published', 'web-comic', 'novel', 'artbook'].sort().join(), await ids('format'));
    const twice = await p.evaluate(() => { const seen = new Map(), out = []; for (const b of document.querySelectorAll('.mf-body .mf-chip[data-id]')) { const n = b.querySelector('.mf-n').textContent.toLowerCase(); if (seen.has(n)) out.push([n, seen.get(n), b.dataset.id]); seen.set(n, b.dataset.id); } return out.filter((x) => !x.some((y) => /^(origin|read|sort|ext):/.test(y))); }); ok(`${tag}: no word twice on the panel`, !twice.length, twice);
    await p.evaluate(() => window.__mf.set('type=webtoon')); ok(`${tag}: «webtoon» of an old link is the long strip`, await state('long-strip', 'format') === 'yes' && await strip() === '+long-strip', await strip()); await p.click('.mf-reset'); await number();
    await audit('as opened');

    // ---------- wanted, left out, off ----------
    if (!pc) { const at = (i) => p.$eval(chip(i, 'genre'), (b) => Math.round(b.getBoundingClientRect().top)); await p.$eval(chip('drama', 'genre'), (b) => b.scrollIntoView({ block: 'center' })); const a = await at('drama'); await tap('drama', 'genre'); const b = await at('drama'); await tap('drama', 'genre'); await tap('drama', 'genre'); ok(`${tag}: the first chip chosen, and the last one taken off, move nothing under the finger`, Math.abs(a - b) < 2 && Math.abs(await at('drama') - a) < 2 && await strip() === '', [a, b, await at('drama')]); await number(); }
    await tap('fantasy', 'genre'); ok(`${tag}: a tap wants it, said in words`, await state('fantasy', 'genre') === 'yes' && await p.evaluate((w) => { const b = document.querySelector('[data-g="genre"] [data-id="fantasy"]'); return b.getAttribute('aria-pressed') === 'true' && b.getAttribute('aria-label').includes(w) && document.querySelector('.mf-say').textContent.includes(w); }, LANG === 'ar' ? 'مطلوب' : 'Required'));
    ok(`${tag}: the works of that tag counted; how many extensions can filter by it`, await number() === 2 && /4/.test(await p.textContent('[data-g="ext"] .mf-hint')) && /^7$/.test(await p.textContent('[data-g="ext"] .mf-badge')), [await p.textContent('[data-g="ext"] .mf-hint'), await p.textContent('[data-g="ext"] .mf-badge')]);
    await tap('harem', 'theme'); await tap('harem', 'theme'); ok(`${tag}: a second tap leaves it out`, await state('harem', 'theme') === 'no' && await number() === 1 && await p.evaluate((w) => document.querySelector('[data-g="theme"] [data-id="harem"]').getAttribute('aria-label').includes(w), LANG === 'ar' ? 'مستبعد' : 'Left out'));
    ok(`${tag}: chosen things in a strip, the wanted first`, await strip() === '+fantasy -harem', await strip());
    if (pc) ok(`${tag}: the results change while one clicks`, (await p.evaluate(() => window.__mf.titles())).join() === 'Salt Road');
    ok(`${tag}: each group tells how many were chosen in it`, await p.evaluate(() => /\d/.test(document.querySelector('[data-g="genre"] .mf-badge.has')?.textContent) && !!document.querySelector('[data-g="theme"] .mf-badge.has') && !document.querySelector('[data-g="others"] .mf-badge.has')));
    await tap('harem', 'theme'); ok(`${tag}: a third tap takes it off`, await state('harem', 'theme') === '');
    if (pc) await p.click(chip('harem', 'theme'), { button: 'right' }); else { const b = await p.locator(chip('harem', 'theme')); await b.scrollIntoViewIfNeeded(); const r = await b.boundingBox(); const cdp = await ctx.newCDPSession(p); const at = [{ x: r.x + r.width / 2, y: r.y + r.height / 2 }]; await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at }); await sleep(700); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); await sleep(100); }
    ok(`${tag}: ${pc ? 'a right click' : 'a long press'} leaves it out at once`, await state('harem', 'theme') === 'no', await state('harem', 'theme')); await sleep(200);

    // ---------- all or any ----------
    await tap('action', 'genre'); ok(`${tag}: all of the wanted tags: nothing, and the button says so`, await number() === 0 && await p.$eval('.mf-show', (b) => b.disabled)); await shot('none');
    await p.click('[data-g="genre"] .mf-seg button:last-child'); ok(`${tag}: any of them`, await number() === 2, await number()); ok(`${tag}: «leave out» has its own any or all once two are left out`, await p.$eval('.mf-mode', (e) => e.hidden));
    await p.click('[data-g="genre"] .mf-seg button:first-child'); await tap('action', 'genre'); await tap('action', 'genre'); await number();
    await tap('comedy', 'genre'); await tap('comedy', 'genre'); ok(`${tag}: … and it is there with two`, !(await p.$eval('.mf-mode', (e) => e.hidden))); await tap('comedy', 'genre');

    // ---------- a tag by its name elsewhere ----------
    await p.fill('[data-field="tag"]', 'Artes Marciales'); ok(`${tag}: a tag found by its Spanish name, the rest out of the way`, await until(() => document.querySelector('.mf-found .mf-chip')?.dataset.id === 'martial-arts') && await p.evaluate(() => /Artes/i.test(document.querySelector('.mf-found .mf-chip small').textContent) && !document.querySelector('[data-g="genre"]').getClientRects().length)); await shot('find');
    await p.focus('[data-field="tag"]'); await p.keyboard.press('Escape');
    ok(`${tag}: Escape empties the field first`, await p.$eval('[data-field="tag"]', (i) => i.value === '') && !!(await p.$('.mf')));
    await p.fill('[data-field="tag"]', LANG === 'ar' ? 'فنون قتالية' : 'مدرسة'); ok(`${tag}: … and by one in another script`, await until(() => document.querySelectorAll('.mf-found .mf-chip').length > 0)); await p.fill('[data-field="tag"]', 'martial arts'); await p.focus('[data-field="tag"]'); await p.keyboard.press('Enter'); await p.fill('[data-field="tag"]', '');
    ok(`${tag}: Enter wants the first one found`, await state('martial-arts', 'theme') === 'yes');
    await p.click('.mf-reset'); ok(`${tag}: Reset: nothing chosen, everything counted`, await number() === 10 && await strip() === '' && await p.$eval('.mf-reset', (b) => b.disabled));

    // ---------- people ----------
    await p.fill('[data-field="artist"]', 'noor'); ok(`${tag}: a field in use has one ring, its frame's`, await p.evaluate(() => { const i = document.querySelector('[data-field="artist"]'); const s = getComputedStyle(i), f = getComputedStyle(i.parentElement); return document.activeElement === i && s.boxShadow === 'none' && s.borderRadius === '0px' && s.outlineStyle === 'none' && f.boxShadow !== 'none'; })); ok(`${tag}: names while one types: one person of two catalogues once, voices not`, await until(() => document.querySelectorAll('[data-g="people"] .mf-people:first-child .mf-name').length === 3 && /^Noor Zaman/.test(document.querySelector('.mf-name').textContent)) && await p.$$eval('[data-g="people"] .mf-people:first-child .mf-name', (l) => l.map((b) => b.querySelector('.mf-n').textContent)).then((l) => l[0] === 'Noor Zaman' && l[1] === 'Noor Tamsin' && /noor/.test(l[2])), await p.$$eval('.mf-name', (l) => l.map((b) => b.textContent))); await shot('names');
    await p.focus('[data-field="artist"]'); await p.keyboard.press('Enter'); ok(`${tag}: an artist wanted`, await number() === 2 && (await strip()).startsWith('+artist:'), [await strip(), await number()]);
    await p.evaluate(() => window.__mf.names({ sourceId: '102', adult: false, works: [{ url: '/k', title: 'Kettle Song', sourceId: '102', artist: 'Hana Orimoto (折本ハナ)' }] })); const first = '[data-g="people"] .mf-people:first-child'; await p.fill('[data-field="artist"]', '折本'); ok(`${tag}: a name only an extension's answer had, by its Japanese spelling`, await until(() => /Orimoto/i.test(document.querySelector('[data-g="people"] .mf-people:first-child .mf-name')?.textContent ?? '')) , await p.$$eval(`${first} .mf-name`, (l) => l.map((b) => b.textContent))); await p.fill('[data-field="artist"]', '');
    await p.fill('[data-field="author"]', 'Noor Zaman'); await until(() => document.querySelectorAll('[data-g="people"] .mf-people:nth-child(2) .mf-name').length > 0); await p.keyboard.press('Enter'); const who = '[data-g="people"] .mf-people:nth-child(2) .mf-picked .mf-chip'; await p.click(who);
    ok(`${tag}: the same person left out as author`, await p.$eval(who, (b) => b.classList.contains('no')) && await number() === 1, await strip()); if (pc) ok(`${tag}: … in the results`, (await p.evaluate(() => window.__mf.titles())).join() === 'Salt Road');
    await p.fill('[data-field="magazines"]', '周刊少年'); ok(`${tag}: a magazine by its Chinese name`, await until(() => /Weekly/.test(document.querySelector('[data-g="people"] .mf-people:nth-child(3) .mf-name')?.textContent))); await p.fill('[data-field="magazines"]', '');
    await p.click('.mf-reset');
    await p.fill('[data-field="groups"]', 'harbor'); await p.keyboard.press('Enter'); await sleep(900); ok(`${tag}: a name taken at once: its list does not come back over the empty field`, await p.evaluate(() => { const w = document.querySelector('[data-g="people"] .mf-people:nth-child(4)'); return w.querySelector('input').value === '' && !w.querySelectorAll('.mf-name').length && w.querySelectorAll('.mf-picked .mf-chip').length === 1; }), await strip());
    await p.evaluate(() => window.__mf.set('in=fr&from=-th')); ok(`${tag}: a language set from outside stands in its group`, await state('read:fr', 'read') === 'yes' && await state('origin:th', 'origin') === 'no'); await p.click('.mf-reset');

    // ---------- always left out ----------
    await p.click('.mf-always'); ok(`${tag}: «Always leave out manhwa»: its chip says so, the count falls`, await state('type:manhwa', 'type') === 'no' && await number() === 9 && await p.evaluate(() => window.__mf.Q.leftOut().types.join() === 'manhwa') && await strip() === '');
    await tap('type:manhwa', 'type'); ok(`${tag}: asking for manhwa lifts it for this search`, await state('type:manhwa', 'type') === 'yes' && await number() === 1); await tap('type:manhwa', 'type'); ok(`${tag}: … and off again it is left out as before`, await state('type:manhwa', 'type') === 'no' && await number() === 9);
    await tap('harem', 'theme'); await tap('harem', 'theme'); await p.click('[data-g="always"] .mf-gh'); const hold = '[data-g="always"] .mf-chip'; await until((s) => document.querySelectorAll(s).length > 4, hold); await p.click(`${hold}:last-child`);
    ok(`${tag}: what this search leaves out can be kept out for good`, await p.evaluate(() => window.__mf.Q.leftOut().tags.join() === 'harem')); await p.click('.mf-reset'); ok(`${tag}: … and stays out`, await number() === 8 && await state('harem', 'theme') === 'no', await number()); await audit('at the end');
    await p.click('.mf-always'); await p.evaluate(() => window.__mf.Q.setLeftOut({ tags: [] })); await p.click('[data-g="always"] .mf-gh');

    // ---------- 18+ ----------
    const adults = () => p.evaluate(() => ['hentai', 'smut', 'rating:erotica', 'rating:explicit'].filter((id) => document.querySelector(`.mf [data-id="${id}"]`)).length); const findOf = async (t) => { await p.fill('[data-field="tag"]', t); await sleep(150); const l = await p.$$eval('.mf-found .mf-chip', (x) => x.map((b) => b.dataset.id)); return l; };
    ok(`${tag}: 18+ off: its ratings and tags are not there, nor found, nor hinted at`, await adults() === 0 && !(await findOf('hentai')).includes('hentai') && !/18/.test(await p.textContent('.mf'))); await p.fill('[data-field="tag"]', '');
    ok(`${tag}: … a theme shown only with 18+ on is found by its name all the same, to leave it out`, !(await p.$('[data-g="theme"] [data-id="incest"]')) && (await findOf('incest')).includes('incest')); await p.fill('[data-field="tag"]', '');
    await p.evaluate(() => window.__mf.prefs({ adult: true })); ok(`${tag}: on: they are there, the open panel follows`, await until(() => !!document.querySelector('.mf [data-id="rating:explicit"]')) && await adults() === 4 && !!(await p.$('[data-g="theme"] [data-id="incest"]')));
    ok(`${tag}: a tag for children can only be left out`, (await findOf('lolicon'))[0] === 'loli'); await p.click('.mf-found [data-id="loli"]'); ok(`${tag}: … at the first tap`, await p.$eval('.mf-found [data-id="loli"]', (b) => b.classList.contains('no'))); await p.fill('[data-field="tag"]', '');
    await tap('hentai', 'genre'); await tap('rating:safe', 'rating'); ok(`${tag}: one 18+ tag and three ratings chosen`, /hentai/.test(await strip()) && /rating:explicit/.test(await strip()), await strip());
    await p.evaluate(() => window.__mf.prefs({ adult: false })); ok(`${tag}: off again: gone at once, from the search too`, await until(() => !document.querySelector('.mf [data-id="hentai"], .mf [data-id="rating:explicit"]')) && !/hentai|explicit|erotica/.test(await strip()), await strip());
    await p.click('.mf-reset');
    // («Safe» is found by its name: leaving it out asks for all the other ratings there are, not for those that are not there.)
    await findOf(LANG === 'ar' ? 'آمن' : 'safe'); await p.$eval('.mf-found [data-id="rating:safe"]', (b) => b.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))); ok(`${tag}: leaving out «safe» while 18+ is off names no rating for adults`, await strip() === '+rating:suggestive', await strip()); await p.click('.mf-reset');
    await p.evaluate(() => { window.__mf.prefs({ adult: true }); window.__mf.set('on=102,107'); }); const many = () => p.evaluate(() => document.querySelectorAll('[data-g="ext"] .mf-row:last-child .mf-chip').length);
    ok(`${tag}: an extension for adults chosen beside another`, await until(() => document.querySelectorAll('[data-g="ext"] .mf-row:last-child .mf-chip').length === 2), await many()); await p.evaluate(() => window.__mf.prefs({ adult: false })); ok(`${tag}: … gone from the choice with the switch, the other stays`, await many() === 1 && /102$/.test(await p.evaluate((pc) => (pc ? window.__mf.link() : 'on=102'), pc)), [await many(), await link()]); await p.click('.mf-reset');

    // ---------- a word only the reader's own extensions have ----------
    const learned = '[data-g="learned"]'; ok(`${tag}: no group for words of the extensions while there are none`, await p.$eval(learned, (g) => g.hidden));
    await p.evaluate(async () => { const tri = (words) => [{ kind: 'group', name: 'Genres', fields: ['Action', 'Adventure', 'Comedy', 'Drama', 'Fantasy', 'Romance', 'Horror', 'Mystery', 'School Life', 'Isekai', ...words].map((name) => ({ kind: 'tri', name, state: 0 })) }]; await window.__mf.learn({ sourceId: 'x1', pkg: 'x1', adult: false, name: 'Tea House', fields: tri(['Night Market', 'Weaponsmith', 'Lolicon']) }); await window.__mf.learn({ sourceId: 'x2', pkg: 'x2', adult: false, name: 'Ink Pier', fields: tri(['night-markets']) }); await window.__mf.learn({ sourceId: 'x3', pkg: 'x3', adult: true, name: 'Late Pier', fields: tri(['Garter Belt']) }); });
    ok(`${tag}: they come by themselves into the open panel, each once, none about children or only for adults`, await until((s) => { const g = document.querySelector(s); return !g.hidden && g.querySelector('.mf-badge').textContent === '2'; }, learned), await p.$eval(learned, (g) => g.textContent));
    await p.click(`${learned} .mf-gh`); const market = `${learned} .mf-chip:first-child`; ok(`${tag}: … the one more extensions have first, and how many`, await until((s) => /Night Market/.test(document.querySelector(s)?.textContent) && /2$/.test(document.querySelector(s).textContent), market));
    await p.click(market); ok(`${tag}: … wanted like any other, in the strip by its name`, /^\+~/.test(await strip()) && await p.$eval(market, (b) => b.classList.contains('yes')) && await p.evaluate((pc) => /Night Market/.test(document.querySelector(pc ? '.rv .mf-chosen' : '.mf .mf-chosen').textContent), pc), await strip()); await p.click(`${learned} .mf-gh`); await p.click('.mf-reset');

    // ---------- numbers, extensions ----------
    const low = '[data-num="years"] .rs-th:first-of-type'; await p.focus(low); await p.keyboard.press(LANG === 'ar' ? 'ArrowLeft' : 'ArrowRight'); ok(`${tag}: a year by the keyboard, said in words`, /1960/.test(await p.$eval(low, (e) => e.getAttribute('aria-valuetext'))) && /1960/.test(await p.textContent('[data-num="years"] .mf-val')));
    const line = await p.locator('[data-num="chapters"] .rs-line'); await line.scrollIntoViewIfNeeded(); await line.evaluate((e) => e.scrollIntoView({ block: 'center' })); const lb = await line.boundingBox(); const x = LANG === 'ar' ? lb.x + lb.width * 0.72 : lb.x + lb.width * 0.28; if (pc) await p.mouse.click(x, lb.y + 2); else await p.touchscreen.tap(x, lb.y + 2);
    ok(`${tag}: a ${pc ? 'click' : 'tap'} on the line moves the nearer end`, /20/.test(await p.textContent('[data-num="chapters"] .mf-val')) && await number() > 0, await p.textContent('[data-num="chapters"] .mf-val')); await p.click('.mf-reset');
    await tap('added:7', 'added'); await tap('added:30', 'added'); await tap('audience:none', 'audience'); ok(`${tag}: added within a month: one of them at a time; no audience given`, await state('added:7', 'added') === '' && await state('added:30', 'added') === 'yes' && await strip() === '+audience:none +added', await strip());
    if (pc) ok(`${tag}: … in the link`, await link() === 'for=none&added=30', await link()); await tap('added:any', 'added'); ok(`${tag}: … any time again`, await strip() === '+audience:none', await strip()); await p.click('.mf-reset');
    await tap('ext:pick', 'ext'); await p.waitForSelector('.mf-src'); ok(`${tag}: extensions to choose from: those that run, none for adults`, await p.$$eval('.mf-src', (l) => l.map((b) => b.dataset.id)).then((l) => l.length === 7 && !l.includes('107') && !l.includes('108')), await p.$$eval('.mf-src', (l) => l.map((b) => b.dataset.id)));
    await p.fill('.mf-sheet input', 'marsa'); await p.click('.mf-src[data-id="102"]'); await p.keyboard.press('Escape'); ok(`${tag}: one chosen: only its works`, await until(() => !document.querySelector('.mf-sheet')) && await number() === 1 && !!(await p.$('.mf')), await number());

    // ---------- saved ----------
    await tap('drama', 'genre'); await p.click('.mf-save'); await p.waitForSelector('.mf-sheet'); await p.fill('.mf-sheet input[type="text"]', 'Marsa drama'); await p.click('.mf-sheet .sheet-actions .btn'); await until(() => !document.querySelector('.mf-sheet'));
    await p.click('.mf-reset'); await number(); await p.click('.mf-save'); await p.click('.mf-savedrow .mf-src'); ok(`${tag}: a saved search brings everything back`, await number() === 1 && /\+drama/.test(await strip()) && /sources/.test(await strip()), await strip());

    // ---------- keys ----------
    if (pc) {
      await p.focus(chip('action', 'genre')); const next = LANG === 'ar' ? 'ArrowLeft' : 'ArrowRight'; const at = () => p.evaluate(() => document.activeElement.dataset.id); const second = await p.$$eval('[data-g="genre"] .mf-chip', (l) => { const i = l.findIndex((b) => b.dataset.id === 'action'); return l[(i + 1) % l.length].dataset.id; });
      await p.keyboard.press(next); ok(`${tag}: the arrows go from chip to chip`, await at() === second, [await at(), second]); await p.keyboard.press('ArrowDown'); ok(`${tag}: … and from line to line`, await p.evaluate((s) => document.activeElement.matches('.mf-chip') && document.activeElement.getBoundingClientRect().top > document.querySelector(`[data-g="genre"] [data-id="${s}"]`).getBoundingClientRect().bottom, second));
      const here = await at(); await p.keyboard.press('Space'); const a = await state(here, 'genre'); await p.keyboard.press('Space'); const b = await state(here, 'genre'); await p.keyboard.press('Space'); ok(`${tag}: Space goes round: wanted, left out, off`, [a, b, await state(here, 'genre')].join() === 'yes,no,', [here, a, b]);
      ok(`${tag}: a group is one stop for Tab`, await p.$$eval('[data-g="genre"] .mf-chip[tabindex="0"]', (l) => l.length) === 1);
      await p.click('.rv .mf-chosen .mf-chip[data-id="drama"]'); ok(`${tag}: a chip taken off over the results is off in the panel`, await state('drama', 'genre') === '');
    }
    // (Many clicks, few questions; never the same one twice running.)
    const before = await p.evaluate(() => window.__mf.asked.length); await p.evaluate(async () => { for (const id of ['action', 'comedy', 'crime', 'horror', 'mystery']) { document.querySelector(`[data-g="genre"] [data-id="${id}"]`).click(); await new Promise((r) => setTimeout(r, 60)); } }); await number(); const asks = await p.evaluate((n) => window.__mf.asked.slice(n), before);
    ok(`${tag}: five quick taps ask once or twice`, asks.length <= 2, asks); await p.click('.mf-reset'); await number(); ok(`${tag}: never the same question twice running`, await p.evaluate(() => window.__mf.asked.every((l, i, a) => l !== a[i - 1])), await p.evaluate(() => window.__mf.asked.flatMap((l, i, a) => (l === a[i - 1] ? [a.slice(Math.max(0, i - 3), i + 2)] : []))));

    // ---------- closing keeps what was chosen ----------
    await tap('fantasy', 'genre'); await number(); if (pc) { await p.focus(chip('fantasy', 'genre')); await p.keyboard.press('Escape'); } else await p.evaluate(() => window.dispatchEvent(new Event('kt:back')));
    ok(`${tag}: ${pc ? 'Escape' : 'Back'} closes it, the choices kept`, await until(() => !document.querySelector('.mf')) && await p.evaluate(() => window.__mf.link() === 'tags=fantasy' && !document.querySelector('.rv').inert), await p.evaluate(() => window.__mf.link()));
    await p.click('.rv-filter'); await p.waitForSelector('.mf-type .mf-chip'); ok(`${tag}: opened again, they are there`, await state('fantasy', 'genre') === 'yes'); await number(); await p.click('.mf-show'); ok(`${tag}: the button closes it and shows them`, await until(() => !document.querySelector('.mf')) && await p.evaluate(() => window.__mf.last()) === 'tags=fantasy');
    // ---------- the link ----------
    const l = 'tags=fantasy,-harem&type=-manhwa&status=ongoing&year=2010-&author=Ilya+Marsh'; await p.evaluate((l) => window.__mf.set(l), l); await p.click('.rv-filter'); await p.waitForSelector('.mf-type .mf-chip');
    ok(`${tag}: a link sets it all`, await state('fantasy', 'genre') === 'yes' && await state('harem', 'theme') === 'no' && await state('type:manhwa', 'type') === 'no' && await state('status:ongoing', 'status') === 'yes' && await p.$eval('[data-g="people"] .mf-people:nth-child(2) .mf-picked .mf-chip', (b) => b.classList.contains('yes')) && await p.evaluate(() => window.__mf.link()) === l, await p.evaluate(() => window.__mf.link())); await shot('link');
    // ---------- every tag there is ----------
    const t0 = Date.now(); const n = await p.evaluate(() => { const go = () => document.querySelectorAll('.mf-g.folds .mf-gh[aria-expanded="false"]').forEach((b) => b.click()); go(); go(); document.querySelectorAll('.mf-chip[data-id$=":all"]').forEach((b) => b.click()); return document.querySelectorAll('.mf-chip').length; }); const ms = Date.now() - t0; const each = await p.evaluate(() => { const b = document.querySelector('[data-g="genre"] [data-id="drama"]'); const t = performance.now(); for (let i = 0; i < 30; i++) b.click(); document.body.getBoundingClientRect(); return (performance.now() - t) / 30; });
    ok(`${tag}: all ${n} chips open (${ms} ms), a tap costs ${each.toFixed(1)} ms`, n > 420 && each < 60, [n, each]); await audit('everything open');
    ok(`${tag}: no errors`, !errs.length, errs); await ctx.close();
  }
  await br.close(); web.close(); console.log(fails ? `${fails} failed` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
