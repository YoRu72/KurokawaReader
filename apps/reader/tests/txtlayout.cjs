// node tests/txtlayout.cjs [en|ar]: a plain .txt book as a Chinese web novel comes (src/formats/text.ts, shared.ts
// textToParagraphs / decodeText, furigana.ts isJapanese, reader.lazy.css .kr-text / .kr-rule), on a phone (360×804):
//  1. its language: Chinese with a writer's name in katakana stays Chinese (no Japanese dictionary offered); a
//     kanji-heavy Japanese text is still Japanese; Chinese without any kana is Chinese;
//  2. its ruler lines («=====…», «#####…») are one line high each, never wrapped, and the text keeps them (search);
//  3. every line of a block starts at the same place — with no indent and with one chosen (each line alike);
//  4. its «第一章 …» lines between «#####» lines make its contents (the top bar names the chapter read);
//  5. GBK, Big5, Shift-JIS, EUC-KR and UTF-16 without its mark open as text; CRLF and lines of full-width spaces
//     part the paragraphs; the title is read from «书名：…» past a ruler line; UTF-16 without its mark whose bytes
//     are all below 80 (English; Arabic little-endian) opens as text too, not as UTF-8 full of NULs;
//  6. a place kept when lines of full-width spaces did not part paragraphs (Locator without `split`, its block counted
//     over the larger paragraphs then) opens where it was, not at the paragraph that number names now.
// The books are made here (made-up text; the legacy encodings built from the browser's own decoders).
const { chromium } = require('playwright'); const http = require('http'); const fs = require('fs'); const path = require('path'); const os = require('os');
const DIST = process.env.KR_DIST ? path.resolve(process.env.KR_DIST) : path.resolve(__dirname, '../dist');
const LANG = process.argv[2] === 'ar' ? 'ar' : 'en';
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.png': 'image/png', '.ttf': 'font/ttf' };
const server = http.createServer((req, res) => { let f = path.join(DIST, decodeURIComponent(req.url.split('?')[0])); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html'); res.setHeader('Content-Type', MIME[path.extname(f)] || 'application/octet-stream'); fs.createReadStream(f).pipe(res); });
let fails = 0; const ok = (n, c, x) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (c || x === undefined ? '' : '  ' + JSON.stringify(x).slice(0, 600))); if (!c) fails++; };
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-txtlayout-'));

// ---- the books
const EQ = '='.repeat(60), HASH = '#'.repeat(60);
const LINES = ['“今天的风好大啊！”', '街道上人来人往，卖花的老人推着车慢慢走过，孩子们在桥边追逐打闹，远处传来钟声。', '“这已经是第几次了？”', '“第三次了吧，这种事情每天都会发生。”', '“走吧，别管闲事了。”'];
const TITLES = ['第一章 桥边的约定', '第二章 夜里的灯火', '第三章 远方来信'];
function novel() {
  const out = [EQ, '书名：星河彼岸的旅人', '作者：青木ノゾミ', '来源：示例书库 example.invalid/book/1', '状态：连载中（更新于2024-03-01）', '标签：奇幻 冒险', '说明：全书三章，均为示例章节。', EQ, '',
    '【简介】', '【示例征文活动】', '在遥远的星河彼岸，少年林远踏上了寻找故乡的旅程。', '“我一定会找到回家的路。”', '面对未知的旅途，林远一如既往地笑着。', EQ, '', '', ''];
  for (const t of TITLES) { out.push(HASH, t, HASH, ''); for (let i = 0; i < 8; i++) for (const l of LINES) out.push(l, '　　'); }
  return out.join('\r\n');
}
const JA = ['東京都内の高等学校に通う少年は、放課後に図書館で古い地図を見つけた。', '地図には見知らぬ山脈と河川が記されており、彼は友人と共に調査を始めることにした。', '「本当に存在する場所なのか」と友人は疑問を口にした。', '翌日、二人は郷土資料室で記録を調べ、明治時代の測量図と照合した。'].join('\n\n');
const ZH = ['春天来了，城市里的花都开了。', '他每天早上骑车去学校，路上经过一座古老的石桥。', '“明天我们一起去看海吧。”她说。'].join('\n\n');

// Legacy encodings, built from the browser's (Node's) own decoders: every two-byte sequence and its character.
const table = (enc) => { const m = new Map(); const d = new TextDecoder(enc, { fatal: true });
  for (let a = 0x81; a <= 0xfe; a++) for (let b = 0x40; b <= 0xfe; b++) { try { const s = d.decode(new Uint8Array([a, b])); if ([...s].length === 1 && !m.has(s)) m.set(s, [a, b]); } catch { /* not a character */ } }
  return m; };
const encode = (text, enc) => { const t = table(enc); const out = []; for (const ch of text) { const c = ch.codePointAt(0); if (c < 0x80) out.push(c); else { const b = t.get(ch); if (!b) throw new Error(`${enc} lacks ${ch}`); out.push(...b); } } return Buffer.from(out); };
const ENC_ZH = '第一章 桥边的约定\n\n街道上人来人往，卖花的老人推着车慢慢走过。\n\n“这已经是第几次了？”他问道。';
const ENC_TW = '第一章 橋邊的約定\n\n街道上人來人往，賣花的老人推著車慢慢走過。\n\n「這已經是第幾次了？」他問道。';
const ENC_JA = '第一章 橋の約束\n\n通りには人が行き交い、花売りの老人が車をゆっくりと押していった。\n\n「これで何度目だろう」と彼は聞いた。';
const ENC_EN = 'Chapter One\n\nThe ferryman rowed the empty boat across the grey lake.\n\nHe counted the lanterns on the far shore.';
const ENC_AR = 'الفصل الأول\n\nجدف المراكبي بالقارب الفارغ عبر البحيرة الرمادية.\n\nوعد الفوانيس على الشاطئ البعيد.';
const ENC_KO = '제1장 다리의 약속\n\n거리에는 사람들이 오가고, 꽃을 파는 노인이 수레를 천천히 밀고 지나갔다.\n\n"이게 몇 번째야?" 그가 물었다.';

(async () => {
  await new Promise((r) => server.listen(0, r)); const base = `http://127.0.0.1:${server.address().port}/`;
  const write = (name, data) => { const f = path.join(TMP, name); fs.writeFileSync(f, data); return f; };
  const files = {
    novel: write('xinghe.txt', novel()), ja: write('chizu.txt', JA), zh: write('chuntian.txt', ZH),
    gbk: write('gbk.txt', encode(ENC_ZH, 'gb18030')), big5: write('big5.txt', encode(ENC_TW, 'big5')), sjis: write('sjis.txt', encode(ENC_JA, 'shift_jis')),
    euckr: write('euckr.txt', encode(ENC_KO, 'euc-kr')), u16le: write('u16le.txt', Buffer.from(ENC_ZH, 'utf16le')), u16be: write('u16be.txt', Buffer.from(ENC_ZH, 'utf16le').swap16()),
    u16en: write('u16en.txt', Buffer.from(ENC_EN, 'utf16le')), u16enbe: write('u16enbe.txt', Buffer.from(ENC_EN, 'utf16le').swap16()), u16ar: write('u16ar.txt', Buffer.from(ENC_AR, 'utf16le')),
  };
  const br = await chromium.launch(); const errors = [];
  const ctx = await br.newContext({ viewport: { width: 360, height: 804 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: LANG });
  ctx.setDefaultTimeout(20000);
  await ctx.addInitScript((l) => { if (sessionStorage.getItem('kr.test.init')) return; sessionStorage.setItem('kr.test.init', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); }, LANG);
  const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(base); await p.waitForSelector('.library-view'); await p.waitForTimeout(600);
  const books = () => p.evaluate(() => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const q = r.result.transaction('books').objectStore('books').getAll(); q.onsuccess = () => res(q.result); }; }));
  const importBook = async (file) => {
    await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(300);
    const before = new Set((await books()).map((b) => b.id));
    await p.setInputFiles('.library-view input[type=file]', [file]);
    for (let i = 0; i < 160; i++) {
      const b = (await books()).find((x) => !before.has(x.id)); if (b) return b;
      await p.evaluate(() => { const s = [...document.querySelectorAll('.sheet')].pop(); s?.querySelector('.sheet-actions button, button.btn')?.click(); });
      await p.waitForTimeout(250);
    }
    throw new Error('not imported: ' + file);
  };
  const open = async (b) => {
    await p.evaluate((id) => { location.hash = `#/read/${id}`; }, b.id);
    await p.waitForSelector('.reader-flow .kr-content p', { state: 'attached', timeout: 30000 }); await p.waitForTimeout(1500);
  };
  const cjk = () => p.evaluate(() => document.querySelector('[data-cjk]')?.dataset.cjk ?? '');
  const japaneseOffered = () => p.evaluate(() => [...document.querySelectorAll('body *')].some((e) => !e.children.length && /17\s*MB|Furigana|ふりがな|振り仮名|التشكيل الياباني/i.test(e.textContent ?? '') && e.getBoundingClientRect().height > 0));

  // 1–4: the web novel.
  const nb = await importBook(files.novel);
  ok('the title is read from «书名：…» past the ruler line', nb.title === '星河彼岸的旅人', nb.title);
  await open(nb);
  ok('a Chinese novel with a name in katakana is Chinese', (await cjk()) === 'zh', await cjk());
  ok('… and is not offered the Japanese dictionary', !(await japaneseOffered()));
  const lay = await p.evaluate(() => {
    const ps = [...document.querySelectorAll('.reader-flow p.kr-txt')];
    const lh = parseFloat(getComputedStyle(ps[0]).lineHeight) || 30;
    const rules = [...document.querySelectorAll('.reader-flow .kr-rule')].map((e) => Math.round(e.getBoundingClientRect().height));
    /** The left edge of the first character of each line of a block (ruler lines left out). */
    const starts = (blk) => { const out = []; const w = document.createTreeWalker(blk, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { if (n.parentElement.closest('.kr-rule')) continue; let i = 0; for (const line of n.data.split('\n')) { if (line.trim()) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); out.push(Math.round(r.getClientRects()[0]?.left ?? -1)); } i += line.length + 1; } } return out; };
    const head = ps[0], intro = ps.find((x) => x.textContent.includes('【简介】'));
    const plain = starts(head).concat(starts(intro)), dialogue = ps.filter((x) => x.textContent.startsWith('“')).slice(0, 3).map((x) => starts(x)[0]);
    document.querySelector('.reader-flow .kr-content').style.setProperty('--r-indent', '5em');
    const indented = starts(head).concat(starts(intro), ps.filter((x) => x.textContent.startsWith('“')).slice(0, 3).map((x) => starts(x)[0]));
    document.querySelector('.reader-flow .kr-content').style.removeProperty('--r-indent');
    return { lh, rules, plain, dialogue, indented, headText: head.textContent, paras: ps.length, anchors: document.querySelectorAll('.reader-flow p.kr-txt[id*="txt-c"]').length };
  });
  ok('every ruler line is drawn, one line high (none wrapped)', lay.rules.length === 3 + 2 * TITLES.length && lay.rules.every((h) => h > 0 && h <= lay.lh * 1.2), lay);
  ok('… and the text keeps its characters', lay.headText.startsWith(EQ + '\n书名：') && lay.headText.endsWith('\n' + EQ), lay.headText.slice(0, 80));
  ok('every line of a block starts at the same place', new Set(lay.plain.concat(lay.dialogue)).size === 1, lay);
  ok('… and with an indent chosen, every line alike', new Set(lay.indented).size === 1 && lay.indented[0] > lay.plain[0], lay);
  ok('lines of full-width spaces part the paragraphs', lay.paras === 2 + TITLES.length * (1 + 8 * LINES.length), lay.paras);
  ok('its chapter lines make its contents', lay.anchors === TITLES.length, lay.anchors);
  await p.evaluate(() => { [...document.querySelectorAll('.reader-flow p.kr-txt')].find((x) => x.textContent.includes('第二章')).scrollIntoView({ block: 'start' }); });
  await p.waitForTimeout(900);
  const where = await p.evaluate(() => document.querySelector('.reader-view header.topbar, header.topbar')?.textContent ?? '');
  ok('… the top bar names the chapter read', where.includes('第二章 夜里的灯火'), where);
  const sb = await p.evaluate(() => { const e = [...document.querySelectorAll('.reader-flow .kr-rule')][0]; if (!e) return false; const r = e.getBoundingClientRect(); return r.width <= e.parentElement.getBoundingClientRect().width + 1; });
  ok('a ruler line is no wider than its paragraph', sb);

  // 7: a web view older than Chrome 146 (no text-indent each-line): the word taken out of the styles sent, the question
  // about it answered no. Every line still takes the indent of book formatting, and the text keeps its characters.
  {
    const old = await br.newContext({ viewport: { width: 360, height: 804 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, serviceWorkers: 'block', locale: LANG }); old.setDefaultTimeout(20000);
    await old.addInitScript((l) => { localStorage.setItem('kr.lang', l); localStorage.setItem('kr.update.lastCheck', String(Date.now())); const was = CSS.supports.bind(CSS); CSS.supports = (...a) => (/each-line/.test(a.join(' ')) ? false : was(...a)); }, LANG);
    let taken = 0; await old.route(/\.(js|css)(\?|$)/, async (r) => { const a = await r.fetch(); const t = await a.text(); const body = t.replace(/(text-indent: ?[^;{}"]{0,40}?)each-line/g, (_, x) => { taken++; return `${x}each-line-unknown`; }); await r.fulfill({ response: a, body }); });
    const q = await old.newPage(); q.on('pageerror', (e) => errors.push(e.message)); await q.goto(base); await q.waitForSelector('.library-view');
    const text = ['One line of the first block.', 'Another line right under it.', 'And a third.'].join('\n') + '\n\nThe second block, a single line.\n\n' + 'The third block. '.repeat(20);
    await q.locator('input[type=file]').first().setInputFiles(write('oldview.txt', text)); await q.waitForFunction(() => document.querySelector('.book-card:not(.device-card)') || document.querySelector('.reader-flow p')); await q.waitForTimeout(600);
    if (!(await q.$('.reader-flow p'))) await q.locator('.book-card:not(.device-card)').first().click(); await q.waitForSelector('.reader-flow p.kr-txt'); await q.waitForTimeout(600);
    const o = await q.evaluate(() => { const ps = [...document.querySelectorAll('.reader-flow p.kr-txt')], left = ps[0].getBoundingClientRect().left; const out = [];
      for (const p of ps) { const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { let i = 0; for (const line of n.data.split('\n')) { if (line.trim()) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); out.push(Math.round(r.getBoundingClientRect().left - left)); } i += line.length + 1; } } }
      return { out, em: parseFloat(getComputedStyle(ps[0]).fontSize), lines: Math.round(ps[0].getBoundingClientRect().height / parseFloat(getComputedStyle(ps[0]).lineHeight)), text: ps[0].textContent }; });
    ok('an older web view: every line of a plain text is put in by the indent of book formatting', taken >= 1 && o.out.length === 5 && new Set(o.out).size === 1 && o.out[0] >= o.em * 1.9, { taken, ...o });
    const chars = (s) => s.replace(/\u00ad/g, '').replace(/\u00a0/g, ' ');   // (the reader's own, on every web view: soft hyphens, a last word kept with the one before it)
    ok('… no empty line comes between them, and the text keeps its characters', chars(o.text) === text.split('\n\n')[0] && o.lines === 3, { ...o, codes: [...o.text].filter((c) => c > '~').map((c) => c.codePointAt(0)) });
    await old.close();
  }

  // 6: a place kept before lines of full-width spaces parted paragraphs: its old block 4 is the second chapter's text
  // (now the paragraph after that chapter's title, 2 + 41 + 1 = 44), not today's paragraph 4.
  await p.evaluate(() => { location.hash = '#/'; }); await p.waitForSelector('.library-view'); await p.waitForTimeout(1000);
  await p.evaluate((id) => new Promise((res) => { const r = indexedDB.open('kurokawa-reader'); r.onsuccess = () => { const st = r.result.transaction('books', 'readwrite').objectStore('books'); const q = st.get(id); q.onsuccess = () => { const b = q.result; b.progress = { bookId: id, block: 4, offset: 0, pct: 0.35 }; st.put(b).onsuccess = () => res(); }; }; }), nb.id);
  await open(nb);
  const at = await p.evaluate(() => { const ps = [...document.querySelectorAll('.reader-flow p.kr-txt')]; const i = ps.findIndex((x) => x.getBoundingClientRect().bottom > 70); return { i, text: ps[i]?.textContent.slice(0, 20), prev: ps[i - 1]?.textContent.slice(0, 80) }; });
  ok('a place kept by the old paragraph count opens where it was (the second chapter\'s text)', Math.abs(at.i - 44) <= 1, at);

  // 1: other languages.
  await open(await importBook(files.ja));
  ok('kanji-heavy Japanese is still Japanese', (await cjk()) === 'ja', await cjk());
  await open(await importBook(files.zh));
  ok('Chinese without kana is Chinese', (await cjk()) === 'zh', await cjk());

  // 5: encodings.
  const first = () => p.evaluate(() => [...document.querySelectorAll('.reader-flow p.kr-txt')].map((x) => x.textContent).join('\n\n'));
  for (const [k, want, line] of [['gbk', ENC_ZH, '卖花的老人'], ['big5', ENC_TW, '賣花的老人'], ['sjis', ENC_JA, '花売りの老人'], ['euckr', ENC_KO, '꽃을 파는 노인'], ['u16le', ENC_ZH, '卖花的老人'], ['u16be', ENC_ZH, '卖花的老人'], ['u16en', ENC_EN, 'grey lake'], ['u16enbe', ENC_EN, 'grey lake'], ['u16ar', ENC_AR, 'البحيرة الرمادية']]) {
    await open(await importBook(files[k]));
    const got = (await first()).replace(/[“”]/g, '"');  // (typographic quotes are the reader's, on by default)
    ok(`${k}: opens as its text`, got === want.replace(/[“”]/g, '"'), got.slice(0, 60));
    ok(`${k}: … «${line}» found`, got.includes(line));
  }

  ok('no page errors', errors.length === 0, errors.slice(0, 5));
  await br.close(); server.close(); fs.rmSync(TMP, { recursive: true, force: true });
  console.log(fails ? `${fails} FAILED` : 'all passed'); process.exit(fails ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
