// Words selected with a finger in the real Android app (android-check-reader.yml, input «drive_select»): the debug APK in an
// emulator, the system's own long press and its two handles, which no made-up phone has (tests/selectpick.cjs asks the rest of
// one). In a text with vowel signs the reader keeps the system's menu away (src/main.ts): the handles must be there all the same.
//   KT_PKG=app.kurokawa.reader node apps/reader/tests/drive/selecthandles.mjs --out <folder>
import fs from 'node:fs'; import path from 'node:path';
import { attach, BACK, grab, Hand, key, must, PKG, sh, sleep, until, writePng } from '../../../tools/tests/drive/droid.mjs';
const OUT = process.argv[process.argv.indexOf('--out') + 1]; fs.mkdirSync(OUT, { recursive: true }); const PDFS = new URL('../pdf2docx/corpus3/pdf/', import.meta.url);
const rows = []; const step = async (name, fn) => { const t = Date.now(); let r; try { r = await fn(); } catch (e) { r = { ok: false, note: String(e.message).slice(0, 1200) }; try { shot('failed-' + rows.length); } catch { /* the phone is gone */ } } rows.push({ name, ...r }); console.log(`${r.ok ? 'ok  ' : 'NOT OK'} ${name} (${Date.now() - t} ms)  ${r.note ?? ''}`); return r.ok; };
const shot = (n) => { writePng(grab(), path.join(OUT, `${n}.png`)); return `${n}.png`; };
const html = (lang, title, ps) => Buffer.from(`<!DOCTYPE html><html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"><title>${title}</title></head><body>${ps.map((p) => `<p>${p}</p>`).join('\n')}</body></html>`);
const BOOKS = {
  English: { file: ['River Notes.html', html('en', 'River Notes', ['The keeper lit the lamp before the harbour woke. It burned until noon.', ...Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} goes on for a line or two of plain words, so that there is something to read. It has a second sentence.`)])], word: 'lamp', in: '.kr-content', scroll: '.reader-scroll' },
  Arabic: { file: ['Signs.html', html('ar', 'Signs', ['إِنَّ الحَمْدَ لِلَّهِ نَحْمَدُهُ وَنَسْتَعِينُهُ. وَنَشْكُرُهُ عَلَى نِعَمِهِ.', 'أَمَّا بَعْدُ فَإِنَّ أَصْدَقَ الحَدِيثِ كِتَابُ اللَّهِ.', ...Array.from({ length: 40 }, () => 'هَذِهِ فِقْرَةٌ مِنَ الكَلَامِ تَطُولُ سَطْرًا أَوْ سَطْرَيْنِ لِيَكُونَ فِي الصَّفْحَةِ مَا يُقْرَأُ. وَفِيهَا جُمْلَةٌ ثَانِيَةٌ.')])], word: 'الحَمْدَ', rtl: true, in: '.kr-content', scroll: '.reader-scroll' },
  'English PDF': { file: ['Lamp Keeper.pdf', fs.readFileSync(new URL('book-xelatex.pdf', PDFS))], word: 'father', page: 5, in: '.pdf-page .textLayer', scroll: '.pdf-scroll' },
  'Arabic PDF': { file: ['Lessons.pdf', fs.readFileSync(new URL('arabic-lo.pdf', PDFS))], word: 'اسْتَقَامَ', rtl: true, page: 1, zoom: 2.4, // (One page, zoomed as it is read on a phone: whole, it has nothing to scroll.)
    in: '.pdf-page .textLayer', scroll: '.pdf-scroll' },
};
/** Google's services end themselves now and then on a phone just started, and Android ends with them every app that reads a font through them:
 *  the phone's log (select-run.sh keeps it here) says so. Then, and for nothing else, the app is opened once more. */
const swept = () => { let log = ''; try { log = fs.readFileSync(path.join(OUT, 'logcat.txt'), 'latin1'); } catch { /* no log here */ } return log.split('\n').filter((l) => l.includes(`:${PKG}/`) && /ActivityManager.*Killing \d+:.* in dying proc com\.google\.android\.gms/.test(l)).length; };
const opened = async (fn) => { for (let n = swept(); ;) { try { return await fn(); } catch (e) { const now = swept(); if (now === n) throw e; n = now; console.log('Android ended the app with Google’s services: opened again'); } } };
let page, hand; const start = async () => { sh(`am start -W -n ${PKG}/.MainActivity`); page = await attach(9223); hand = new Hand(page, { log: (x) => console.log(x) }); await page.seen('.library-view', 60000); await sleep(1500); };
const said = () => page.evaluate(() => getSelection().toString().replace(/\s+/g, ' ').trim()), top = (b) => page.evaluate((s) => Math.round(document.querySelector(s).scrollTop), b.scroll);
const px = (x, y) => `${Math.round(hand.cal.x + x * hand.cal.dpr)} ${Math.round(hand.cal.y + y * hand.cal.dpr)}`;
/** The middle of the word in the text, where it is on the screen with nothing over it. */
const find = (b) => page.evaluate(([s, w]) => { for (const root of document.querySelectorAll(s)) { const t = document.createTreeWalker(root, 4); let n, i; while ((n = t.nextNode())) if ((i = n.data.indexOf(w)) >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); const q = r.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2; if (q.height && q.top > 60 && q.bottom < innerHeight - 160 && root.contains(document.elementFromPoint(x, y))) return { x, y, h: q.height }; } } return null; }, [b.in, b.word]);
/** The text at its beginning again (a PDF at its page), nothing selected: what one step did is not the next one's. */
async function anew(b) { await page.evaluate((s) => { getSelection().removeAllRanges(); document.querySelector(s).scrollTop = 0; }, b.scroll); await sleep(500); if (b.page) { await page.evaluate((n) => window.__krPdfViewer.goTo(n), b.page); await sleep(1200); } if (b.zoom) await page.evaluate(([s, w, box]) => { const t = document.createTreeWalker(document.querySelector(s), 4), r = document.createRange(); let n; while ((n = t.nextNode())) if (n.data.includes(w)) { r.setStart(n, n.data.indexOf(w)); r.setEnd(n, n.data.indexOf(w) + w.length); document.querySelector(box).scrollLeft += r.getBoundingClientRect().left - innerWidth * 0.4; return; } }, [b.in, b.word, b.scroll]); await sleep(b.zoom ? 900 : 0); }
/** Where the selection's end is, and the handle hung under it (an Android handle hangs outward: left of the left end, right of the right one). */
const end = (b) => page.evaluate((rtl) => { const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return null; const r = s.getRangeAt(0).cloneRange(); let n = r.endContainer, i = r.endOffset;
  // (Let go between two words of a PDF, the end is the next word's element, before its first letter: the handle stands there.)
  if (n.nodeType !== 3) { const k = n.childNodes[i], w = document.createTreeWalker(k ?? n, NodeFilter.SHOW_TEXT); let t = k?.nodeType === 3 ? k : w.nextNode(); while (!k && w.nextNode()) t = w.currentNode; if (t) { n = t; i = k ? 0 : t.length; } }
  r.setStart(n, Math.max(0, i - 1)); r.setEnd(n, i); const q = [...r.getClientRects()].filter((c) => c.height).pop() ?? s.getRangeAt(0).getBoundingClientRect(); return { x: (rtl ? q.left : q.right) + (rtl ? -9 : 9), y: q.bottom + 12, h: q.height }; }, !!b.rtl);
/** How far along its line the end of what is selected can be slid to another letter (px, to either side), or undefined. */
const beside = (b, e) => page.evaluate(([s, x, y]) => [-70, 70, -110, 110, -40, 40].find((d) => {
  if (!document.elementFromPoint(x + d, y)?.closest(s)) return false;
  const c = document.caretRangeFromPoint(x + d, y), g = getSelection().getRangeAt(0); if (c?.startContainer.nodeType !== 3 || (c.startContainer === g.endContainer && c.startOffset === g.endOffset)) return false;
  const r = document.createRange(); r.setStart(c.startContainer, Math.max(0, c.startOffset - 1)); r.setEnd(c.startContainer, Math.min(c.startContainer.length, c.startOffset + 1)); const w = r.getBoundingClientRect(); return Math.abs(w.left + w.width / 2 - x - d) < 20;
}), [b.in, e.x, e.y - 12 - e.h / 2]);
/** What stands where a place was looked for beside the end, for a step that finds none. */
const around = (b, e) => page.evaluate(([s, x, y]) => { const g = getSelection().getRangeAt(0), n = g.endContainer, name = (q) => (q ? `${q.nodeName}${q.className ? `.${String(q.className?.baseVal ?? q.className).split(' ')[0]}` : ''}` : 'nothing');
  return `the end: ${name(n)} ${g.endOffset}/${n.length ?? n.childNodes.length} «${(n.data ?? n.textContent).slice(Math.max(0, g.endOffset - 12), g.endOffset)}|${(n.data ?? '').slice(g.endOffset, g.endOffset + 12)}» at ${Math.round(x)},${Math.round(y)} of ${innerWidth}×${innerHeight}; beside it ${[-110, -70, -40, 40, 70, 110].map((d) => { const el = document.elementFromPoint(x + d, y), c = document.caretRangeFromPoint(x + d, y); return `${d}: ${name(el)}${el?.closest(s) ? '' : ' (not the text)'} ${c ? `${name(c.startContainer)} ${c.startOffset} «${(c.startContainer.data ?? '').slice(0, 10)}»` : '-'}`; }).join('; ')}`;
}, [b.in, e.x, e.y - 12 - e.h / 2]);
/** A place one line or more below the end of what is selected, amid the words of its line (so that the end can be slid to either side there), or null. */
const amid = (b, e) => page.evaluate(([s, x, y, h]) => {
  const at = (px, py) => { if (!document.elementFromPoint(px, py)?.closest(s)) return false; const c = document.caretRangeFromPoint(px, py); if (c?.startContainer.nodeType !== 3) return false;
    const r = document.createRange(); r.setStart(c.startContainer, Math.max(0, c.startOffset - 1)); r.setEnd(c.startContainer, Math.min(c.startContainer.length, c.startOffset + 1)); const w = r.getBoundingClientRect(); return Math.abs(w.left + w.width / 2 - px) < 20 && Math.abs(w.top + w.height / 2 - py) < h * 0.4; };
  for (let dy = h * 1.6; dy < h * 9; dy += h / 4) for (const px of [0.5, 0.4, 0.6, 0.3, 0.7].map((f) => innerWidth * f)) if ([-70, -35, 0, 35, 70].every((d) => at(px + d, y + dy))) return { x: px, y: y + dy };
  return null;
}, [b.in, e.x, e.y - 12 - e.h / 2, e.h]);
async function held(b) { await page.evaluate(() => getSelection().removeAllRanges()); await sleep(600); const w = must(await find(b), `«${b.word}» is not on the screen`); const p = px(w.x, w.y); sh(`input swipe ${p} ${p} 900`); await sleep(1300); return said(); }

await step('the app opens and takes the books', () => opened(async () => {
  await start(); await page.evaluate(() => { for (const [k, v] of Object.entries({ 'kr.lang': 'en', 'kr.update.lastCheck': String(Date.now()), 'kr.visual': JSON.stringify({ bookPage: 'never', tapToTurn: false, turnAnimation: 'none' }) })) localStorage.setItem(k, v); setTimeout(() => location.reload(), 50); }); await sleep(3000); page.close(); page = await attach(9223); hand = new Hand(page, { log: (x) => console.log(x) }); await page.seen('.library-view', 60000); await sleep(1500);
  await page.evaluate((all) => { const dt = new DataTransfer(); for (const [n, b] of all) dt.items.add(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], n)); const i = document.querySelector('.library-view input[type=file]'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); }, Object.values(BOOKS).map((b) => [b.file[0], b.file[1].toString('base64')]));
  const got = await until(async () => { const all = await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result.map((b) => [b.id, `${b.fileName} ${b.title}`])); }; })); for (const b of Object.values(BOOKS)) b.id = all.find(([, n]) => n.includes(path.parse(b.file[0]).name))?.[0]; return Object.values(BOOKS).every((b) => b.id); }, 90000, 1000);
  return { ok: !!got, note: `web view ${await page.evaluate(() => `${navigator.userAgent.match(/Chrome\/(\d+)/)[1]}, ${matchMedia('(pointer: coarse)').matches ? 'a finger' : 'no finger, it says'} (${navigator.maxTouchPoints} at once)`)}; ${Object.entries(BOOKS).map(([k, b]) => `${k} ${b.id ? 'in' : 'missing'}`).join(', ')}` };
}));
for (const [kind, b] of Object.entries(BOOKS)) {
  const name = kind.toLowerCase().replace(/ /g, '-');
  await step(`${kind}: a word held is picked`, async () => {
    await page.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id); await page.waitFor((s) => !!document.querySelector(s), b.in, 40000, kind); await sleep(2500);
    if (b.page) { await page.evaluate((n) => window.__krPdfViewer.goTo(n), b.page); await page.waitFor((n) => window.__krPdfViewer.shown.get(n)?.text === 'done', b.page, 30000, 'the page’s words'); await sleep(1200); if (b.zoom) { await page.evaluate((f) => window.__krPdfViewer.zoom(f), b.zoom); await sleep(3000); await anew(b); } }
    await hand.ready(); await sleep(700); const got = await held(b), menu = await page.has('.sel-toolbar'); return { ok: got.includes(b.word) && got.length < b.word.length + 3 && menu, note: `«${got}», the reader's menu ${menu ? 'there' : 'missing'}`, shot: shot(`${name}-held`) };
  });
  await step(`${kind}: its handle, dragged down a line or two, takes more`, async () => {
    const was = await said(), s0 = await top(b), e = must(await end(b), 'nothing is selected'); sh(`input swipe ${px(e.x, e.y)} ${px(e.x, e.y + e.h * 3.2)} 1200`); await sleep(1300); const got = await said(), s1 = await top(b);
    return { ok: got.length > was.length + 5 && got.startsWith(was.split(' ')[0]) && Math.abs(s1 - s0) < 4, note: `«${was}» → «${got.slice(0, 90)}» (${got.length}), scrolled ${s1 - s0}`, shot: shot(`${name}-dragged`) };
  });
  await step(`${kind}: near the screen's foot, its handle slid along the line moves no page`, async () => {
    // (A word of four letters or more on a line 50 to 95 px above the foot, in the first half of its line.)
    const w = must(await until(() => page.evaluate(([s, box, rtl]) => { getSelection().removeAllRanges(); const q = document.querySelector(box), b = q.getBoundingClientRect(), r = document.createRange(); for (const root of document.querySelectorAll(s)) { const t = document.createTreeWalker(root, 4); let n; while ((n = t.nextNode())) for (const m of n.data.matchAll(/[\p{L}\p{M}]{4,}/gu)) { r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); const c = r.getBoundingClientRect(), x = c.left + c.width / 2; if (c.height && c.height < 60 && c.bottom > b.bottom - 95 && c.bottom < b.bottom - 50 && (rtl ? x > innerWidth * 0.42 : x < innerWidth * 0.45) && root.contains(document.elementFromPoint(x, c.top + c.height / 2))) return { x, y: c.top + c.height / 2, w: m[0] }; } } q.scrollTop += 16; return null; }, [b.in, b.scroll, !!b.rtl]), 12000, 300), 'no word near the foot');
    await sleep(700); const p = px(w.x, w.y); sh(`input swipe ${p} ${p} 900`); await sleep(1300); const was = await said(), s0 = await top(b), e = must(await end(b), 'nothing is selected'), dx = b.rtl ? -110 : 110;
    sh(`input motionevent DOWN ${px(e.x, e.y)}; ${Array.from({ length: 10 }, (_, i) => `input motionevent MOVE ${px(e.x + dx * (i + 1) / 10, e.y)}`).join('; ')}`); await sleep(500); const under = (await said()).length; sh(`input motionevent UP ${px(e.x + dx, e.y)}`); await sleep(1500); const got = await said(), s1 = await top(b);
    return { ok: Math.abs(s1 - s0) < 4 && got.length > was.length && got.length < was.length + 60, note: `«${was}» → «${got.slice(0, 90)}» (${under} under the finger, then ${got.length}), scrolled ${s1 - s0}`, shot: shot(`${name}-foot`) };
  });
  await step(`${kind}: the beginning gone up off the screen, the handle taken again keeps it`, async () => {
    await anew(b); await held(b); let e = must(await end(b), 'nothing is selected'); const to = must(await amid(b, e), 'no line with words on both sides'); sh(`input swipe ${px(e.x, e.y)} ${px(to.x + (b.rtl ? -9 : 9), to.y + 12 + e.h / 2)} 1200`); await sleep(1500); const was = await said();
    await page.evaluate((s) => { const q = document.querySelector(s); q.scrollTop += getSelection().getRangeAt(0).getClientRects()[0].bottom - q.getBoundingClientRect().top + 14; }, b.scroll); await sleep(1500);
    e = must(await end(b), 'nothing is selected any more'); const dx = (await beside(b, e)) ?? must(null, `no word beside the end — ${await around(b, e)}`); sh(`input motionevent DOWN ${px(e.x, e.y)}; ${Array.from({ length: 7 }, (_, i) => `input motionevent MOVE ${px(e.x + dx * (i + 1) / 7, e.y)}`).join('; ')}`); await sleep(500); const under = (await said()).length;
    sh(`input motionevent UP ${px(e.x + dx, e.y)}`); await sleep(1500); const got = await said(); shot(`${name}-again`);
    return { ok: was.length > b.word.length + 5 && got !== was && got.slice(0, 12) === was.slice(0, 12) && Math.abs(got.length - was.length) < 60, note: `«${was.slice(0, 30)}…» (${was.length}) → «${got.slice(0, 30)}…» (${under} under the finger, then ${got.length})` };
  });
  await step(`${kind}: held at the screen's foot it goes on down the page, and stops`, async () => {
    await anew(b); await held(b); const e = must(await end(b), 'nothing is selected'), was = await said(), s0 = await top(b), y1 = (await page.evaluate((s) => document.querySelector(s).getBoundingClientRect().bottom, b.scroll)) - 40, mv = Array.from({ length: 8 }, (_, i) => `input motionevent MOVE ${px(e.x, e.y + (y1 - e.y) * (i + 1) / 8)}`);
    sh(`input motionevent DOWN ${px(e.x, e.y)}; ${mv.join('; ')}`); for (let i = 0; i < 12; i++) sh(`input motionevent MOVE ${px(e.x, y1 + i % 2)}`); const s1 = await top(b); shot(`${name}-edge`); sh(`input motionevent UP ${px(e.x, y1)}`); await sleep(1500); const s2 = await top(b); await sleep(700); const got = await said();
    return { ok: s1 - s0 > 100 && (await top(b)) === s2 && got.length > was.length + 20, note: `scrolled ${s1 - s0}, ${s2 - s1} more after; ${was.length} → ${got.length} letters` };
  });
  await step(`${kind}: the button takes the sentence; are the handles still there?`, async () => {
    await anew(b); const was = await held(b); await hand.tap('.sel-toolbar .grow'); await sleep(1200); const got = await said(); shot(`${name}-grown`);
    const e = must(await end(b), 'nothing is selected'); sh(`input swipe ${px(e.x, e.y)} ${px(e.x, e.y + e.h * 2.2)} 900`); await sleep(1200); const now = await said();
    return { ok: got.length > was.length + 5, note: `«${was}» → «${got.slice(0, 90)}»; the handle ${now !== got && now.length > got.length ? 'is there: it took more' : `is not there (then «${now.slice(0, 60)}»)`}` };
  });
  await step(`${kind}: Back with a word selected`, async () => { await anew(b); const was = await held(b); key(BACK); await sleep(1500); const lib = await page.has('.library-view'); if (!lib) { key(BACK); await page.seen('.library-view', 20000); } await sleep(1000); return { ok: !!was, note: `«${was}», then ${lib ? 'the library at once' : 'the book is still open'}` }; });
}
await step('no fault in the page', async () => ({ ok: !page.errors.some((e) => e.startsWith('pageerror')), note: page.errors.slice(0, 3).join(' | ') }));
const bad = rows.filter((r) => !r.ok).length;
fs.writeFileSync(path.join(OUT, 'summary.md'), `### Words selected with a finger in the real Reader: ${bad ? `NOT OK (${bad})` : 'ok'}\n\n| Step | Result | Note |\n|---|---|---|\n${rows.map((r) => `| ${r.name} | ${r.ok ? 'ok' : '**not ok**'} | ${String(r.note ?? '').replace(/\|/g, '\\|')} |`).join('\n')}\n`);
page?.close(); process.exit(bad ? 1 : 0);
