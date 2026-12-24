// The switch for adults, in a real page: every place that names manga on one page (tests/helpers/mangaPlaces.ts, drawn by the
// calls the screens have to make of src/manga/policy.ts), the switch turned on and off, and the whole document looked
// through each time — text, attributes, pictures — for anything of a work or a source for adults. Then parental controls,
// a second window, and a start of the app with it off.
// Run: node tests/mangaswitch.cjs
const path = require('node:path'), http = require('node:http'), esb = require('esbuild'); const { chromium } = require('playwright'); const { inject } = require('./helpers/mangaFake.cjs');
let failed = 0; const ok = (what, c, got) => { if (!c) failed++; console.log(`${c ? 'ok  ' : 'FAIL'} ${what} ${c || got === undefined ? '' : JSON.stringify(got).slice(0, 900)}`); };
const PLACES = ['discover', 'search', 'library', 'updates', 'history', 'home', 'downloads', 'notes', 'widget', 'recent', 'saved'];
const NIGHT = ['After Closing', 'Night Quay', 'Night shelf', 'hentai', 'smut', 'erotica', 'explicit', 'pornographic', '>Adult<', 'Tin Kettle', 'lolicon', 'source-107', '>loli<', '>shota<', 'Adult Cast', 'aria-checked="true"'];

(async () => {
  const js = (await esb.build({ entryPoints: [path.join(__dirname, 'helpers/mangaPlaces.ts')], bundle: true, write: false, format: 'iife', platform: 'browser', target: ['es2022'], logLevel: 'error' })).outputFiles[0].text;
  const web = http.createServer((q, r) => { const p = q.url.split('?')[0]; r.writeHead(p === '/' || p === '/app.js' ? 200 : 404, { 'content-type': p === '/app.js' ? 'text/javascript' : 'text/html; charset=utf-8' }); r.end(p === '/app.js' ? js : p === '/' ? '<!doctype html><title>Places</title><body><script src="/app.js"></script>' : ''); }); await new Promise((f) => web.listen(0, '127.0.0.1', f));
  const br = await chromium.launch(), ctx = await br.newContext(), errors = []; await ctx.addInitScript(inject());
  // (And one that must not be there whatever is on: a name and the word that rules it out.)
  await ctx.addInitScript(() => { window.__ktMangaEngine.WORKS['107'].push({ url: '/n/kettle', title: 'Tin Kettle', author: 'Anon', genres: ['Adult', 'Lolicon'], list: [] }); });
  const open = async () => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(`http://127.0.0.1:${web.address().port}/`); await p.waitForSelector('body[data-ready]', { state: 'attached' }); return p; };
  // Everything in the document but its script and the switch itself: text, attributes, and pictures' addresses as they read.
  const all = (p) => p.evaluate(() => { const d = document.documentElement.cloneNode(true); d.querySelectorAll('script, #switch').forEach((x) => x.remove()); let t = d.outerHTML; try { t = t.replace(/%[0-9A-F]{2}(?:%[0-9A-F]{2})*/g, (x) => decodeURIComponent(x)); } catch { /* as it is */ } return t; });
  const count = (p) => p.evaluate((ids) => Object.fromEntries(ids.map((id) => { const s = document.getElementById(id); return [id, [s.querySelectorAll('li').length, Number(/\((\d+)\)$/.exec(s.querySelector('h2').textContent)[1])]]; })), PLACES);
  const found = async (p, words) => { const t = (await all(p)).toLowerCase(); return words.filter((w) => t.includes(w.toLowerCase())); }; const flip = (p) => p.click('#switch');

  const page = await open(); let left = await found(page, NIGHT); ok('switched off: nothing for adults anywhere in the document', !left.length, left); const off = await count(page), was = await all(page);
  // (Not among the tags: «Hidden identity» is one.)
  ok('… every place has its other works, and counts only those', PLACES.every((k) => off[k][0] === off.library[0] && off[k][0] > 3 && off[k][0] === off[k][1]), off); ok('… nowhere a word that something is hidden, but on the downloads that run', (await page.evaluate(() => [...document.querySelectorAll('section:not(#tags)')].filter((s) => /hidden|locked|\b18\b/i.test(s.textContent)).map((s) => `${s.id}: ${s.querySelector('p')?.textContent}`))).join() === 'downloads: 1 hidden');
  await flip(page); const on = await count(page), t = await all(page); ok('switched on: one more in every place', PLACES.every((k) => on[k][0] === off[k][0] + 1 && on[k][0] === on[k][1]), on); ok('… its shelf, its source, the ratings and the words for adults are there', ['After Closing', 'Night Quay', 'Night shelf', 'explicit', 'Hentai', 'Smut'].every((w) => t.includes(w)));
  left = await found(page, ['Tin Kettle', 'Lolicon']); ok('… what is never shown is not', !left.length, left);
  for (let i = 0; i < 5; i++) await flip(page); left = await found(page, NIGHT); ok('on and off again, five times: gone each time, and the page is as it was', !left.length && (await all(page)) === was, left);
  // A second window of the app hears of it.
  const two = await open(); await flip(two); await page.waitForFunction(() => document.querySelector('#switch').getAttribute('aria-checked') === 'true'); ok('switched on in another window: here too', (await count(page)).library[0] === on.library[0]); await flip(two); await page.waitForFunction(() => document.querySelector('#switch').getAttribute('aria-checked') === 'false'); left = await found(page, NIGHT); ok('… and off', !left.length, left); await two.close();
  // Parental controls: no switch, and nothing for adults, though it was on.
  await flip(page); await page.evaluate(() => window.parent2.set()); left = await found(page, NIGHT); ok('parental controls set while it is on: all gone at once, and the switch with it', !left.length && !(await found(page, ['>loli<', '>shota<'])).length && (await page.locator('#switch').count()) === 0, left);
  await page.reload(); await page.waitForSelector('body[data-ready]', { state: 'attached' }); left = await found(page, NIGHT); ok('… after a start too', !left.length && (await page.locator('#switch').count()) === 0, left);
  await page.evaluate(() => window.parent2.off()); ok('… taken off: as he had it, nothing lost', JSON.stringify(await count(page)) === JSON.stringify(on)); await flip(page);
  await page.reload(); await page.waitForSelector('body[data-ready]', { state: 'attached' }); left = await found(page, NIGHT); ok('started with the switch off: nothing for adults, from the first drawing on', !left.length && JSON.stringify(await count(page)) === JSON.stringify(off), left);
  ok('no error on the page', !errors.length, errors); await br.close(); web.close(); console.log(failed ? `\n${failed} failed` : '\nall passed'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
