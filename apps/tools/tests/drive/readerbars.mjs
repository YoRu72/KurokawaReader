// The phone's bars over a book, a PDF and a comic in the real Android app (android-check-reader.yml, input «drive»): the
// debug APK in an emulator, real touches in the middle of the page. In every frame of the bars coming and going the window
// keeps its size and what is read its place; the reader's buttons stand clear of the clock and of the phone's buttons, as
// the system itself says where those are. The books are made here (the Reader's tests/readbars.cjs asks the same of a made-up phone).
//   KT_PKG=app.kurokawa.reader node apps/tools/tests/drive/readerbars.mjs --out <folder>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { attach, BACK, grab, Hand, key, must, PKG, sh, sleep, until, writePng } from './droid.mjs';
const require = createRequire(new URL('../../../reader/tests/readbars.cjs', import.meta.url)), OUT = process.argv[process.argv.indexOf('--out') + 1]; fs.mkdirSync(OUT, { recursive: true });
const SEL = { text: { page: '.reader-flow p', foot: '.float-toolbar' }, pdf: { page: '.pdf-page', foot: '.pdf-bar' }, comic: { page: '.comic-stage :is(img, canvas)', foot: '.cm-bar' } };
const rows = []; const step = async (name, fn) => { const t = Date.now(); let r; try { r = await fn(); } catch (e) { r = { ok: false, note: String(e.message).slice(0, 500) }; try { shot('failed-' + rows.length); } catch { /* the phone is gone */ } } rows.push({ name, ...r }); console.log(`${r.ok ? 'ok  ' : 'NOT OK'} ${name} (${Date.now() - t} ms)  ${r.note ?? ''}`); return r.ok; };
const shot = (n) => { writePng(grab(), path.join(OUT, `${n}.png`)); return `${n}.png`; };
async function books() {
  const { PDFDocument, StandardFonts } = require('pdf-lib'), { makeCbz } = require('./helpers/comicfixture.cjs'); const doc = await PDFDocument.create(), font = await doc.embedFont(StandardFonts.Helvetica); for (let i = 1; i <= 12; i++) doc.addPage([420, 595]).drawText(`Page ${i}`, { x: 60, y: 540, size: 24, font });
  const text = Array.from({ length: 200 }, (_, i) => `[P${i + 1}] ` + `Words of paragraph ${i + 1}, a line to read on and on. `.repeat(2 + (i * 7) % 6)).join('\n\n');
  return { text: ['River Notes.txt', Buffer.from(text)], pdf: ['Long History.pdf', Buffer.from(await doc.save())], comic: ['Lantern Comic.cbz', Buffer.from(await makeCbz({ pages: 6, width: 400, height: 600 }))] };
}
/** Is anything drawn in the clock's strip? Asked of the picture: Android's own report names the bar of more than one
 *  display and window, and the first one named was «visible» in a run whose pictures show no clock. */
const drawn = (g, to) => { let lo = 255, hi = 0; for (let y = 0; y < to - 4; y++) for (let x = 0; x < g.w; x += 2) { const v = g.px[(y * g.w + x) * 4 + 1]; if (v < lo) lo = v; if (v > hi) hi = v; } return hi - lo > 40; };
const frame = (said, t) => said.match(new RegExp(`type=${t}[^\\n]*?frame=\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\][^\\n]*?visible=(\\w+)`))?.slice(1).map((x) => (/^\d+$/.test(x) ? +x : x === 'true'));

let page, hand; const ids = {};
const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); page = await attach(9223); hand = new Hand(page, { log: (x) => console.log(x) }); await page.seen('.library-view', 60000); await sleep(1500); };
/** Settings put in the page's own storage before the app reads them again. */
const visual = async (v) => { await page.evaluate((x) => { const was = JSON.parse(localStorage.getItem('kr.visual') || '{}'); for (const [k, y] of Object.entries({ 'kr.lang': 'en', 'kr.comicZonesSeen': '1', 'kr.update.lastCheck': String(Date.now()), 'kr.visual': JSON.stringify({ ...was, bookPage: 'never', tapToTurn: false, turnAnimation: 'none', ...x }) })) localStorage.setItem(k, y); location.hash = '#/'; setTimeout(() => location.reload(), 50); }, v); page.close(); await sleep(2500); await start(); };
const read = async (kind) => { await page.evaluate((id) => { location.hash = `#/read/${id}`; }, ids[kind]); await page.waitFor((s) => [...document.querySelectorAll(s)].some((e) => { const r = e.getBoundingClientRect(); return r.height > 8 && r.top < innerHeight && r.bottom > 0; }), SEL[kind].page, 40000, `the ${kind}`); await sleep(2500); };
const leave = async () => { key(BACK); await page.seen('.library-view', 20000); await sleep(1500); };
/** One touch in the middle, and every frame from before it to well after. */
async function touch(kind) {
  await hand.ready(); must(await page.evaluate((s) => {
    const mid = innerHeight / 2, el = [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return r.height > 8 && r.top <= mid + 40 && r.bottom >= mid - 40; }); if (!el) return false;
    const o = window.__still = { go: true, h: [], y: [], frames: 0 }, add = (l, v) => { if (l[l.length - 1] !== v) l.push(v); }; const at = () => { o.frames++; add(o.h, `${innerWidth}x${innerHeight}`); const r = el.getBoundingClientRect(); add(o.y, `${r.left.toFixed(1)},${r.top.toFixed(1)}`); if (o.go) requestAnimationFrame(at); }; at(); return true;
  }, SEL[kind].page), 'nothing to read in the middle of the screen');
  await hand.at(0.5, 0.5); await sleep(1900);
  return page.evaluate((s) => { const o = window.__still; o.go = false; const b = (q) => [...document.querySelectorAll(q)].filter((x) => x.getClientRects().length).map((x) => x.getBoundingClientRect()); const t = b('.reader-view .topbar button'), f = b(`${s} button`); return { h: o.h, y: o.y, frames: o.frames, up: !document.querySelector('.reader-view.immersive'), top: Math.min(...t.map((r) => r.top)), foot: Math.max(...f.map((r) => r.bottom)) }; }, SEL[kind].foot);
}
async function still(kind, { system }) {
  await read(kind); const wrong = []; let note = '', pic = '';
  for (let i = 0; i < 4; i++) {
    const r = await touch(kind), word = r.up ? 'coming' : 'going'; if (r.h.length > 1) wrong.push(`${word}: the window ${r.h.join(' → ')}`); if (r.y.length > 1) wrong.push(`${word}: what is read ${r.y.slice(0, 5).join(' → ')}`);
    const said = sh('dumpsys window', 30000), clock = frame(said, 'statusBars'), nav = frame(said, 'navigationBars'), px = (y) => Math.round(hand.cal.y + y * hand.cal.dpr); seen = drawn(grab(), clock?.[3] ?? 128); if (seen !== (system && r.up)) wrong.push(`${word}: the clock is ${seen ? 'seen' : 'away'}`);
    if (!r.up) { if (!i || i === 1) shot(`${kind}-${system ? 'with' : 'without'}-system-bars-reading`); continue; } pic = shot(`${kind}-${system ? 'with' : 'without'}-system-bars`);
    if (system && clock && px(r.top) < clock[3] - 1) wrong.push(`the top bar's buttons begin at ${px(r.top)}, under the clock to ${clock[3]}`); if (system && nav && nav[1] > 0 && px(r.foot) > nav[1] + 1) wrong.push(`the foot ends at ${px(r.foot)}, under the phone's buttons at ${nav[1]}`);
    note = `${r.frames} frames, window ${r.h[0]}, buttons ${px(r.top)}–${px(r.foot)}, the clock to ${clock?.[3] ?? '?'}, the phone's buttons from ${nav?.[1] ?? '?'}`;
  }
  await leave(); return { ok: !wrong.length, note: wrong.length ? wrong.join('; ') : note, shot: pic };
}

await step('the app opens and takes three books', async () => {
  await start(); const made = await books();
  await page.evaluate(async (all) => { const dt = new DataTransfer(); for (const [n, b] of all) dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n)); const i = document.querySelector('.library-view input[type=file]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }, Object.values(made).map(([n, b]) => [n, b.toString('base64')]));
  const had = await until(async () => { const all = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((b) => [b.id, b.fileName || b.title])); }; })); for (const [k, [n]] of Object.entries(made)) { const b = all.find((x) => path.parse(n).name === path.parse(x[1]).name); if (b) ids[k] = b[0]; } return Object.keys(ids).length === 3; }, 60000, 500);
  return { ok: !!had, note: Object.keys(ids).join(', '), shot: shot('library') };
});
await step('what an older web view must not lose: covers, the first line\'s indent, an upright slider', async () => {
  const card = await page.evaluate(() => [...document.querySelectorAll('.book-card')].map((e) => [Math.round(e.getBoundingClientRect().width), Math.round(e.querySelector('.cover').getBoundingClientRect().width)]));
  await read('text'); const p = await page.evaluate(() => { const e = document.querySelector('.reader-flow p'), c = getComputedStyle(e); return [parseFloat(c.textIndent), parseFloat(c.fontSize), CSS.supports('text-indent', '1em each-line'), navigator.userAgent.match(/Chrome\/(\d+)/)[1]]; }); const pic = shot('indent'); await leave();
  await read('pdf'); if (await page.evaluate(() => !!document.querySelector('.reader-view.immersive'))) { await hand.at(0.5, 0.5); await sleep(1200); } const s = await page.evaluate(() => { const r = document.querySelector('.pdf-bar input[type=range]').getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height), document.querySelector('.pdf-bar').dataset.layout]; }); shot('slider'); await leave();
  return { ok: card.length > 1 && card.every(([a, b]) => Math.abs(a - b) <= 1) && p[0] >= p[1] * 1.9 && (s[2] !== 'side' || s[1] > s[0]), note: `web view ${p[3]}${p[2] ? '' : ' (no each-line)'}; cards and their covers ${JSON.stringify(card)}; the indent ${p[0]} px at ${p[1]} px; the slider ${s.join(' × ')}`, shot: pic };
});
for (const system of [true, false]) {
  await step(system ? 'the phone\'s bars asked for with the reader\'s' : 'the phone\'s bars kept away', async () => { await visual({ hideSystemBars: !system }); return { ok: true }; });
  for (const kind of ['text', 'pdf', 'comic']) await step(`${kind}, ${system ? 'the phone’s bars with the reader’s' : 'the phone’s bars away'}: come and go over what stands still`, () => still(kind, { system }));
  await step('closed: the library is fitted between the phone\'s bars again', async () => { const v = await page.evaluate(() => [innerHeight * devicePixelRatio, getComputedStyle(document.documentElement).getPropertyValue('--sys-top')]), g = grab(), said = sh('dumpsys window', 30000), clock = frame(said, 'statusBars'); return { ok: v[1] === '' && clock?.[4] === true, note: `the page ${Math.round(v[0])} of ${g.h}, the clock ${clock?.[4] ? 'seen' : 'away'}, left over: «${v[1]}»`, shot: shot(`library-after-${system ? 'with' : 'without'}`) }; });
}
await step('no fault in the page', async () => ({ ok: !page.errors.some((e) => e.startsWith('pageerror')), note: page.errors.slice(0, 3).join(' | ') }));
const bad = rows.filter((r) => !r.ok).length;
fs.writeFileSync(path.join(OUT, 'summary.md'), `### The phone's bars in the real Reader: ${bad ? `NOT OK (${bad})` : 'ok'}\n\n| Step | Result | Note |\n|---|---|---|\n${rows.map((r) => `| ${r.name} | ${r.ok ? 'ok' : '**not ok**'} | ${String(r.note ?? '').replace(/\|/g, '\\|')} |`).join('\n')}\n`);
page?.close(); process.exit(bad ? 1 : 0);
