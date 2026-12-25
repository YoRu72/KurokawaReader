// Whose picture stands on whose card, played at random: a small made-up world of works, sources and catalogues, the real library, store,
// finder and cards over it, and after every step the needs a cover has to meet. Used by tests/mangacoverstill.cjs (short, seeded).

/* What the page plays by itself. (No closures over Node here: it is sent over as text.) */
const PAGE = (PICS) => {
  const real = { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window), now: Date.now.bind(Date) }, X = { skew: 0, late: [], n: 0, busy: 0, moved: 0 };
  Date.now = () => real.now() + X.skew; /* (What waits for longer than a few seconds waits for «later»; a shorter pause is made so short that nobody takes it for the end.) */
  // (Who waits a moment to go on, the next try of a picture for example, is not done yet.)
  const short = new Set(), over = (id) => { if (short.delete(id)) { X.busy--; X.moved++; } };
  window.setTimeout = (f, ms = 0, ...a) => { if (!(ms >= 4500)) { if (!(ms > 100)) return real.set(f, ms, ...a); const id = real.set((...b) => { over(id); f(...b); }, 60 + ms / 100, ...a); short.add(id); X.busy++; X.moved++; return id; } const id = -(++X.n); X.late.push({ id, at: Date.now() + ms, f: () => f(...a) }); return id; };
  window.clearTimeout = (id) => { if (id < 0) X.late = X.late.filter((x) => x.id !== id); else { over(id); real.clear(id); } };
  const tx = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { const t = tx.apply(this, a); let on = true; X.busy++; X.moved++; const end = () => { if (on) { on = false; X.busy--; X.moved++; } }; for (const e of ['complete', 'abort', 'error']) t.addEventListener(e, end); return t; };
  const net0 = window.fetch; window.fetch = (...a) => { X.busy++; X.moved++; const end = () => { X.busy--; X.moved++; }, p = net0.apply(window, a); p.then(end, end); return p; };
  if (window.Worker) window.Worker = class extends Worker { constructor(...a) { super(...a); this.left = 0; const end = (all) => { const n = all ? this.left : Math.min(1, this.left); this.left -= n; X.busy -= n; X.moved++; }; this.addEventListener('message', () => end()); this.addEventListener('error', () => end(true)); this.over = () => end(true); } postMessage(...a) { this.left++; X.busy++; X.moved++; return super.postMessage(...a); } terminate() { this.over(); super.terminate(); } };
  // (A picture taken apart or put together is work on its way as well: on a slow machine it takes its time.)
  const works = (o, k) => { const f = o?.[k]; if (f) o[k] = function (...a) { X.busy++; X.moved++; const end = () => { X.busy--; X.moved++; }; if (k === 'toBlob') { const [done, ...r] = a; return f.call(this, (b) => { end(); done(b); }, ...r); } const p = f.apply(this, a); p.then(end, end); return p; }; }; works(window, 'createImageBitmap'); works(window.OffscreenCanvas?.prototype, 'convertToBlob'); works(HTMLCanvasElement.prototype, 'toBlob'); works(HTMLImageElement.prototype, 'decode');
  const nap = (ms) => new Promise((r) => { real.set(r, ms); }), frame = () => new Promise((r) => { let on = true; const go = () => { if (on) { on = false; r(); } }; requestAnimationFrame(go); real.set(go, 120); });
  const quiet = async (min = 110) => { await frame(); await frame(); let still = 0, seen = X.moved; for (const t = real.now(); still < min && real.now() - t < 12_000;) { await nap(12); if (X.busy > 0 || X.moved !== seen) { seen = X.moved; still = 0; } else still += 12; } };

  /* ---------- the world ---------- */
  const MD = '6b1f0c9e-1111-4222-8333-0123456789ab', AL = (n) => `https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx${n}-`;
  const BOOKS = {
    A: { key: 'al:7', ids: { al: 7 }, ref: ['1', '/a'], title: 'Alder Song', by: 'Ann Alder', cat: AL(7), src: 'https://cdn.example/7f3a' },
    B: { key: 'al:9', ids: { al: 9 }, ref: ['9', '/b'], title: 'Birch Night', by: 'Bo Birch', cat: AL(9), src: 'https://img.site9.example/b' },
    C: { key: 'src:5|/c', ids: {}, ref: ['5', '/c'], title: 'Cedar Road', by: 'Cy Cedar', src: 'https://cdn.example/c901' },
    D: { key: `md:${MD}`, ids: { md: [MD] }, ref: ['1', '/d'], title: 'Dogwood', by: 'Di Dogwood', cat: `https://uploads.mangadex.org/covers/${MD}/d`, src: 'https://img.site1.example/d' },
    E: { key: 'src:6|/e', ids: {}, ref: ['6', '/e'], title: 'Elm House', by: 'Ed Elm', src: 'https://img.site6.example/e', secret: true },
    F: { key: 'al:11', ids: { al: 11 }, ref: ['9', '/f'], title: 'Fir Hill', by: 'Fay Fir', cat: AL(11), src: 'https://img.site9.example/f', adult: true },
    G: { key: 'src:8|/g', ids: {}, ref: ['8', '/g'], title: 'Cedar Road', by: 'Cy Cedar', src: 'https://cdn.example/9a2b', twin: 'C' },
  }, ALL = Object.keys(BOOKS), refKey = ([s, u]) => `src:${s}|${u}`, KEY = new Map(ALL.flatMap((L) => [[BOOKS[L].key, L], [refKey(BOOKS[L].ref), L]]));
  let W; const fresh = (seed) => ({ seed, s: seed * 7919 + 13, net: 'on', wait: false, addr: Object.fromEntries(ALL.map((L) => [L, 1])), dead: [], learnt: [], forgot: [], knew: [], off: [], signs: seed % 2 === 1, mixed9: seed % 3 === 0, step: 0, snap: null, log: [], had: {}, veiled: {}, by: {}, then: {}, taint: [], no: [] });
  const rnd = (n) => { W.s = (W.s * 1103515245 + 12345) & 0x7fffffff; return (W.s >> 8) % n; }, pick = (l) => l[rnd(l.length)]; let io = 1; const later = (n) => { io = (io * 1103515245 + 12345) & 0x7fffffff; return (io >> 8) % n; };
  const catOf = (L) => (BOOKS[L].cat ? `${BOOKS[L].cat}q1.jpg` : undefined), srcOf = (L, n = W.addr[L]) => `${BOOKS[L].src}${n}.jpg`;
  const whose = (u) => { const url = V.placeAt(u)?.url ?? u; for (const L of ALL) { if (BOOKS[L].cat && url.startsWith(BOOKS[L].cat)) return L; const m = url.startsWith(BOOKS[L].src) && /^(\d+)\.jpg$/.exec(url.slice(BOOKS[L].src.length)); if (m) return W.dead.includes(`${L}${m[1]}`) ? null : L; } return null; };
  const asked = []; const pic = {}; for (const [L, b] of Object.entries(PICS)) pic[L] = new Blob([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], { type: 'image/png' });
  /** One he chose himself, of the same work: it has a white foot. */ const cut = async (L) => { const i = await createImageBitmap(pic[L]), c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, i.height * 0.8, i.width, i.height); return new Promise((r) => { c.toBlob(r, 'image/png'); }); };
  /** Somebody asked over the network. */
  const net = async (what, signal, f, kind) => {
    X.busy++; X.moved++; asked.push(what); try { await new Promise((res, rej) => { const t = real.set(res, 2 + later(25)); signal?.addEventListener('abort', () => { real.clear(t); rej(new DOMException('gone', 'AbortError')); }, { once: true }); if (signal?.aborted) rej(new DOMException('gone', 'AbortError')); }); if (W.net !== 'on') throw Object.assign(new Error('no answer'), kind ? { kind: 'network' } : {}); return f(); } finally { X.busy--; X.moved++; }
  };
  const bytes = (u) => { const L = whose(u); if (!L) throw Object.assign(new Error('HTTP 404'), { status: 404 }); return pic[L]; };
  const source = (id) => ({ id, name: `Site ${id}`, lang: 'en', home: `https://site${id}.example`, warning: id === '6' || (id === '9' && W.mixed9) ? 'mixed' : 'safe', supported: true, repo: '', pkg: `p${id}`, version: 1, ownServer: false, filters: false, prefs: false, latest: false }), SOURCES = ['1', '5', '6', '8', '9'];
  const entry = (L, full) => ({ sourceId: BOOKS[L].ref[0], url: BOOKS[L].ref[1], title: BOOKS[L].title, author: BOOKS[L].by, cover: srcOf(L), genres: full ? (BOOKS[L].secret ? ['Hentai'] : ['Drama']) : [] });
  const engine = { sources: async () => SOURCES.map(source), details: (id, url, signal) => net(`details ${id}${url}`, signal, () => { const L = ALL.find((x) => BOOKS[x].ref[0] === id && BOOKS[x].ref[1] === url); if (!L) throw Object.assign(new Error('gone'), { kind: 'gone' }); if (BOOKS[L].secret) { W.forgot = W.forgot.filter((x) => x !== L); if (!W.learnt.includes(L)) W.learnt.push(L); } return entry(L, true); }, true) };
  /** What the finder reads by itself: the ratings hear every answer (rating.ts), as in the app; or it is told nothing of whom it is for, and only what the covers learn counts. */
  const finds = { ...engine, details: async (id, url, signal) => { if (W.seed % 2) { const [L] = [...KEY.entries()].filter(([k]) => k === `src:${id}|${url}`).map(([, x]) => x); return net(`details ${id}${url}`, signal, () => entry(L), true); } const m = await engine.details(id, url, signal); V.hearSource({ ask: 'details', sourceId: id, args: [id, url], answer: m }); return m; } };
  const b64 = (s) => btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), signed = async (id, url) => `http://127.0.0.1:7001/i/c/${id}/${Math.floor(Date.now() / 1000) + 3600}/${b64(JSON.stringify({ url }))}/x`;
  const facts = (L) => ({ from: BOOKS[L].ids.al ? 'al' : 'md', at: BOOKS[L].key, ids: BOOKS[L].ids, titles: [{ text: BOOKS[L].title, kind: 'main', from: 'al', lang: 'en' }], authors: [BOOKS[L].by], synopses: [], genres: [], format: 'manga', cover: catOf(L), adult: !!BOOKS[L].adult, rating: BOOKS[L].adult ? 'explicit' : 'safe', full: true });
  async function start(seed) {
    W = JSON.parse(sessionStorage.getItem('world') ?? 'null') ?? fresh(seed); X.skew = W.skew ?? 0; W.forgot = []; const d = await V.coverDeps();
    if (W.signs) engine.cover = finds.cover = signed;
    V.useCovers({ ...d, still: 0, ahead: 0, online: () => W.net !== 'off', load: (u, o) => net(`load ${u}`, o.signal, () => bytes(u)), engine: () => engine, local: (u, signal) => net(`load ${V.unsign(u)?.url}`, signal, () => bytes(V.unsign(u)?.url), true), source: async (id) => (W.off.includes(id) || !SOURCES.includes(id) ? undefined : source(id)), warns: async (id) => (SOURCES.includes(id) ? source(id).warning : undefined), went() {}, turn: (s, x, f) => f() });
    V.useFiller({
      now: Date.now, free: () => W.net !== 'off', keep: V.keep, hand: V.handLinks, its: (w) => V.itsOf(V.shelf(), w), md: (ids, o) => net(`md ${ids}`, o?.signal, () => ids.flatMap((x) => (x === MD ? [facts('D')] : []))), al: (ids, by, o) => net(`al ${ids}`, o?.signal, () => (by === 'al' ? ids.flatMap((x) => ALL.filter((L) => BOOKS[L].ids.al === x).map(facts)) : [])), mb: (w, o) => net('mb', o?.signal, () => null), alNames: (n, o) => net('names al', o?.signal, () => n.map(() => [])), mdNames: (w, o) => net('names md', o?.signal, () => []), mbNames: (n, o) => net('names mb', o?.signal, () => []),
      engine: () => finds, sources: async () => SOURCES.filter((x) => !W.off.includes(x)).map(source), living: async () => new Set(SOURCES.filter((x) => !W.off.includes(x))), went() {}, turn: (s, x, f) => f(),
      everybody: async (q, o) => { for (const id of SOURCES) { const s = source(id); if (W.off.includes(id) || !o.only(s)) continue; const l = await net(`search ${id} ${q.text ?? q.person}`, o.signal, () => ALL.filter((L) => BOOKS[L].ref[0] === id && q.text === BOOKS[L].title).map((L) => V.sourceFacts(entry(L), s))).catch(() => null); if (l && !o.signal.aborted) o.heard(l, s); } },
      library: () => V.mangaLibrary({ sort: 'read' }).map((e) => ({ key: e.workKey, work: e.work })), get: (k) => V.libraryPort.get(k)?.work, full: (k) => V.fullWork(k, { all: true }), write: V.fillWorks, cover: async (key, w) => { const C = await V.covers(); let got = false; await C.want({ key, work: w, lib: true }, () => { got = true; }, 2).done; return got; }, left() {},
    }, 0);
  }

  /* ---------- whose a picture is, by the cards and what he said ---------- */
  // (He speaks of works, whatever key one stood under when he said it: kept here beside the app's own list, by their letters.)
  // (A catalogue's number that came along when two cards were joined stays when he says it of the source's entry alone: then the card is that work's too, for its page and every list, till the two are taken apart.)
  const pair = (a, b) => [a, b].sort().join(''), cards = () => V.mangaLibrary({ all: true }), num = (k) => !k.startsWith('src:'), on = () => V.adultOn();
  const isApart = (a, b) => W.no.includes(pair(KEY.get(a), KEY.get(b))) && !cards().some((c) => (c.workKey === a && num(b) && V.keysOf(c.work).includes(b)) || (c.workKey === b && num(a) && V.keysOf(c.work).includes(a)));
  const say = (l, no) => { W.no = [...W.no.filter((x) => !l.includes(x)), ...(no ? l.filter(([a, b]) => a !== b) : [])]; };
  const keysOn = (e) => [...new Set([e.workKey, ...V.keysOf(e.work)])].filter((k) => k === e.workKey || !isApart(e.workKey, k)), letters = (keys) => new Set(keys.flatMap((k) => KEY.get(k) ?? []));
  function truth(w, learnt = W.learnt) {
    const all = cards(); let e = all.filter((c) => c.workKey === w.key), l; if (!e.length) for (const k of [w.key, ...V.keysOf(w)]) { if (isApart(w.key, k)) continue; e = all.filter((c) => keysOn(c).includes(k) && !isApart(c.workKey, w.key)); if (e.length) break; }
    if (e.length) l = new Set([...e.flatMap((c) => [...letters(keysOn(c))]), ...letters([w.key])]); else l = letters([w.key, ...V.keysOf(w)].filter((k) => k === w.key || (!isApart(w.key, k) && !all.some((c) => keysOn(c).includes(k))))); /* (What stands on a card that he parted from this one is that card's.) */
    // (The same name by the same hand, on nobody's card: found as the same work, till he says that it is not.)
    const free = [['C', 'G'], ['G', 'C']].flatMap(([a, b]) => { const k = refKey(BOOKS[b].ref); return l.has(a) && !l.has(b) && !all.some((c) => keysOn(c).includes(k)) && !isApart(k, e[0]?.workKey ?? w.key) && !isApart(k, BOOKS[a].key) ? [b] : []; }), secret = (keys) => letters(keys).has('E') && learnt.includes('E'), hidden = !on() && (!!w.adult || (e.length ? e.every((c) => secret(keysOn(c)) || !V.libraryPort.get(c.workKey)) : secret([...l].map((L) => BOOKS[L].key))) || !V.mayShow({ ...w, mine: true }, 'library'));
    const can = [...l].some((L) => !(!on() && (BOOKS[L].adult || W.forgot.includes(L))) && ((BOOKS[L].cat && (e.length ? e : [{ work: w }]).some((c) => V.keysOf(c.work).includes(BOOKS[L].key))) || (!W.off.includes(BOOKS[L].ref[0]) && (e.length ? e.flatMap(keysOn) : V.keysOf(w)).includes(refKey(BOOKS[L].ref)))));
    const no = on() ? [] : ['E', 'F'].filter((L) => (L === 'E' ? learnt.includes(L) : all.some((c) => c.work.adult && keysOn(c).some((k) => KEY.get(k) === L)) || e.some((c) => c.work.sourceRefs.some((r) => r.adult && KEY.get(refKey([r.sourceId, r.url])) === L))));
    return { card: e[0]?.workKey, l: new Set([...l, ...free]), its: l, hidden, no, can, sig: JSON.stringify([e.map((c) => [c.workKey, keysOn(c).sort()]), on(), hidden, V.handLinks()]) };
  }
  /* ---------- what stands there ---------- */
  const HUES = {}; for (const [i, L] of Object.keys(PICS).entries()) HUES[L] = i * 45; const seen = new Map(), cv = document.createElement('canvas'), cx = cv.getContext('2d', { willReadFrequently: true });
  /** Whose picture it is, by its colour (and `*`: one he chose). */
  const letter = (i) => { cv.width = 40; cv.height = 60; cx.drawImage(i, 0, 0, 40, 60); const [r, g, b] = [...cx.getImageData(2, 4, 1, 1).data].map((x) => x / 255), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo || 1, h = (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60, f = (x) => Math.min(Math.abs(HUES[x] - h), 360 - Math.abs(HUES[x] - h)); const foot = cx.getImageData(20, 58, 1, 1).data; return Object.keys(HUES).reduce((a, L) => (f(L) < f(a) ? L : a)) + (Math.min(...foot) > 235 ? '*' : ''); };
  async function who(el, again = 0) {
    const i = el.querySelector('img'); if (!i) return null; const src = i.getAttribute('src'); if (!seen.has(src)) {
      try { await i.decode(); } catch { if (again < 5 && (el.querySelector('img') !== i || i.getAttribute('src') !== src)) return who(el, again + 1); return '?'; } seen.set(src, letter(i));
    } return seen.get(src) + (el.classList.contains('blur') || el.classList.contains('cov-blur') ? '~' : '');
  }
  const boxes = [], shelf = document.createElement('div'), row = document.createElement('div'); let changes = new Map(), bared = new Set();
  // (Whether it is in sight is said some frames later, on a slow machine many: till then nobody has begun with it.)
  const sight = new IntersectionObserver((l) => { for (const { target } of l) { sight.unobserve(target); X.busy--; X.moved++; } });
  const box = (w, at = row, o) => { const el = document.createElement('span'); el.className = 'b'; at.append(el); V.showCover(el, w, o); X.busy++; X.moved++; sight.observe(el); return el; };
  const eye = new MutationObserver((l) => { for (const m of l) { const el = (m.target.nodeType === 1 ? m.target : m.target.parentElement)?.closest('.b'); if (!el) continue; X.moved++; const gone = m.type !== 'attributes' && [...m.removedNodes].some((n) => n.nodeName === 'IMG'); if (gone) bared.add(el); if (gone || (m.type === 'attributes' && m.target.nodeName === 'IMG')) changes.set(el, (changes.get(el) ?? 0) + 1); } });
  const stand = (w, name) => { boxes.push({ el: box(w, shelf), w, name }); if (boxes.length > 7) boxes.splice(rnd(4), 1)[0].el.remove(); };

  /* ---------- what he, and the app, do ---------- */
  const ref = (L) => ({ sourceId: BOOKS[L].ref[0], url: BOOKS[L].ref[1], title: BOOKS[L].title, edition: 'main', linkedBy: 'title', ...(BOOKS[L].adult ? { adult: true } : {}) });
  const work = (L, more = {}) => ({ key: BOOKS[L].key, ids: { ...BOOKS[L].ids }, titles: [{ text: BOOKS[L].title, kind: 'main', from: '', lang: 'en' }], authors: [BOOKS[L].by], synopses: [], editions: [], genres: [], format: 'manga', adult: !!BOOKS[L].adult, ...(BOOKS[L].adult ? { adultFrom: ['al'], rating: 'explicit' } : BOOKS[L].cat ? { rating: 'safe' } : {}), sourceRefs: [ref(L)], cover: rnd(3) ? catOf(L) ?? srcOf(L) : srcOf(L), ...more });
  const item = (L) => V.sourceWork(entry(L)), may = (L) => on() || !(BOOKS[L].adult || W.learnt.includes(L)), show = (e) => `${KEY.get(e.workKey)}[${e.work.sourceRefs.map((r) => KEY.get(`src:${r.sourceId}|${r.url}`)).join('')}]`;
  /** It is written down beside its covers that it is for adults. */ const noted = async (L) => (await V.CO.copiesOf([BOOKS[L].key, refKey(BOOKS[L].ref)])).some((c) => c.note?.a || c.note?.x);
  let undos = []; const pages = []; const undo = (name, f, no = [...W.no]) => { undos.push({ name, f: async () => { await f(); W.no = no; }, at: W.step }); };
  const seenCards = () => V.libraryPort.all().sort((a, b) => (a.workKey < b.workKey ? -1 : 1)) /* (not by the time they came in: the same seed is the same story) */, other = (e) => ALL.filter((L) => may(L) && !keysOn(e).includes(refKey(BOOKS[L].ref)) && !isApart(e.workKey, refKey(BOOKS[L].ref)));
  /** The page of a card, opened from a list of its source, may not have the card's key yet. */ const pageKey = (e) => { const k = refKey(BOOKS[KEY.get(e.workKey)].ref); return rnd(3) === 0 && keysOn(e).includes(k) ? k : e.workKey; };
  const OPS = {
    /* (Some are known by their source only, till a catalogue has answered: `refresh`.) */
    add: [9, () => { const L = pick(ALL.filter(may)); if (cards().some((e) => keysOn(e).includes(BOOKS[L].key))) return ''; const bare = BOOKS[L].cat && rnd(3) === 0 && !cards().some((e) => keysOn(e).includes(refKey(BOOKS[L].ref))); V.addToLibrary(bare ? work(L, { key: refKey(BOOKS[L].ref), ids: {}, cover: srcOf(L) }) : work(L)); return `add ${L}${bare ? ', its source only' : ''}`; }],
    join: [10, async () => { const l = seenCards(); if (l.length < 2) return ''; /* (The better card first, as the app does it: AniList's number, MangaDex's, a source's only.) */ const p = pick(l), q = pick(l.filter((x) => x !== p)), rank = (e) => (e.work.ids.al ? 0 : e.work.ids.md?.length ? 1 : 2), [a, b] = rank(p) <= rank(q) ? [p, q] : [q, p], self = rnd(3) === 0 && !(a.work.ids.al && b.work.ids.al) && !keysOn(a).some((x) => keysOn(b).some((y) => isApart(x, y))), all = [a, b].flatMap((e) => e.work.sourceRefs.map((r) => refKey([r.sourceId, r.url])).filter((k) => !isApart(e.workKey, k))), of = (e) => [...letters(V.keysOf(cards().find((c) => c.workKey === e.workKey).work))], two = [of(a), of(b)], r = await V.joinWorks([[a, b]], self ? 'self' : 'user'); if (r) { undo('join', r.undo); if (!self) say(two[0].flatMap((x) => two[1].map((y) => pair(x, y))), false); }
      const one = cards().find((c) => c.workKey === a.workKey), lost = all.filter((k) => !keysOn(one).includes(k)); if (r && lost.length) throw new Error(`the joined card has not ${lost}`); return `join ${show(a)}+${show(b)}${self ? ' by itself' : ''}`; }],
    apart: [11, async () => { const l = await V.joinings(); if (!l.length) return ''; const j = pick(l.slice(0, 3)), i = rnd(j.parts.length), r = await V.takeApart(j, i); if (r) { undo('apart', r.undo); say([j.main, ...j.parts.filter((_, x) => x !== i)].map((h) => pair(KEY.get(h.entry.workKey), KEY.get(j.parts[i].entry.workKey))), true); } return `apart ${KEY.get(j.key)} - ${show(j.parts[i].entry)}`; }],
    undo: [8, async () => { const u = undos.pop(); undos = []; if (!u || W.step - u.at > 2) return ''; await u.f(); return `undo ${u.name}`; }],
    no: [11, async () => { const l = seenCards().filter((e) => e.work.sourceRefs.some((r) => refKey([r.sourceId, r.url]) !== e.workKey && KEY.get(refKey([r.sourceId, r.url])) !== KEY.get(e.workKey))); if (!l.length) return ''; const e = pick(l), r = pick(e.work.sourceRefs.filter((x) => KEY.get(refKey([x.sourceId, x.url])) !== KEY.get(e.workKey))), at = `${r.sourceId}|${r.url}`, me = pageKey(e); V.splitWorks(me, `src:${at}`); await V.addEntries(me, [], [at]); const back = rnd(2) === 0; undo('no', async () => { V.unlinkWorks(me, `src:${at}`); await V.addEntries(me, back ? [r] : [], back ? [] : [at]); }); say([pair(KEY.get(me), KEY.get(`src:${at}`))], true); return `not the same: ${show(e)} - ${KEY.get(`src:${at}`)}${me === e.workKey ? '' : ', on a page known by its source'}`; }],
    yes: [5, async () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), o = other(e).filter((L) => !cards().some((c) => keysOn(c).includes(refKey(BOOKS[L].ref)))); if (!o.length) return ''; const L = pick(o), at = refKey(BOOKS[L].ref), me = pageKey(e); V.linkWorks(me, at); await V.addEntries(me, [ref(L)]); undo('yes', async () => { V.unlinkWorks(me, at); await V.addEntries(me, [], [at.slice(4)]); }); return `the same: ${show(e)} + ${L}`; }],
    grow: [7, async () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), o = other(e).filter((L) => !cards().some((c) => keysOn(c).includes(refKey(BOOKS[L].ref)))); if (!o.length) return ''; const L = pick(o); if (rnd(2)) await V.addEntries(e.workKey, [ref(L)]); else V.refreshWork({ ...e.work, sourceRefs: [...e.work.sourceRefs, ref(L)] }); return `taken for the same: ${show(e)} + ${L}`; }],
    refresh: [7, () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), L = KEY.get(e.workKey); V.refreshWork(work(L)); return `refresh ${show(e)}`; }],
    page: [6, () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), w = structuredClone(e.work); pages.push(w); if (pages.length > 4) pages.shift(); stand(w, `page ${show(e)}`); return `page ${show(e)}`; }],
    stale: [6, () => { if (!pages.length) return ''; const w = pick(pages), n = rnd(4), s = show({ workKey: w.key, work: w }); if (n === 0) V.refreshWork(w); else if (n === 1) V.libraryEntry(w); else if (n === 2) V.marksOf(w); else stand(w, `old page ${s}`); return `old page ${s} ${['refreshes', 'asks', 'reads', 'drawn anew'][n]}`; }],
    list: [9, () => { const L = pick(ALL.filter(may)); stand(item(L), `item ${L}`); return `list ${L}`; }],
    load: [4, () => { const L = pick(ALL.filter(may)), k = pick([BOOKS[L].key, refKey(BOOKS[L].ref)]); stand(V.bareWork(k, BOOKS[L].title, BOOKS[L].adult ? { adult: true } : {}), `download ${L}`); return `a download of ${L}`; }],
    doubles: [2, async () => { await V.tidyDoubles(); return 'gone through for doubles'; }],
    infos: [2, async () => { await V.infosFor(V.libraryPort.all()); return 'the library drawn'; }],
    remove: [5, () => { const l = seenCards(); if (l.length < 2) return ''; const e = pick(l); undo('remove', V.removeFromLibrary(e.workKey)); return `remove ${show(e)}`; }],
    net: [9, () => { const was = W.net; W.net = pick(['on', 'on', 'on', 'off', 'dead'].filter((x) => x !== was)); if (W.net === 'on' && was === 'off') window.dispatchEvent(new Event('online')); if (was === 'dead') W.wait = true; return `network ${W.net}`; }],
    adult: [8, () => { V.setAdult(!on()); return `18+ ${on() ? 'on' : 'off'}`; }],
    later: [6, async () => { const long = rnd(3) === 0; X.skew += long ? 41 * 864e5 : 95_000; const l = X.late.filter((x) => x.at <= Date.now()); X.late = X.late.filter((x) => !l.includes(x)); for (const x of l) x.f(); if (long && W.net === 'on') W.wait = false; return `${long ? 'a month' : 'minutes'} later (${l.length})`; }],
    flush: [5, async () => { await V.filler().flush(); return 'written on the cards'; }],
    wake: [2, async () => { await V.filler().wake(); return 'gone through'; }],
    tidy: [2, async () => { await V.TD.tidyManga(); /* (What was learnt of a work on no card may be forgotten after a month.) */ const on = cards().flatMap(keysOn), l = []; for (const L of W.learnt) if (on.includes(refKey(BOOKS[L].ref)) || await noted(L)) l.push(L); else W.forgot.push(L); W.learnt = l; return 'tidied'; }],
    again: [3, async () => { /* (Its menu offers that only where nobody had one.) */ const l = seenCards().filter((e) => V.coverMissing(e.work)); if (!l.length) return ''; const e = pick(l); await V.coverAgain(e.work); return `look again ${show(e)}`; }],
    renew: [2, async () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l); await V.coverRenew(e.work, new AbortController().signal); return `renew ${show(e)}`; }],
    move: [3, () => { const L = pick(ALL); const gone = rnd(2) === 0; if (gone) { W.dead.push(`${L}${W.addr[L]}`); W.wait = true; } W.addr[L]++; return `another address of ${L}${gone ? ', the old one dead' : ''}`; }],
    source: [3, () => { const id = pick(SOURCES); W.off = W.off.includes(id) ? W.off.filter((x) => x !== id) : [...W.off, id].slice(-2); W.wait = true; return `sources off: ${W.off}`; }],
    choose: [3, async () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), had = (await V.infoOf(e.workKey)).cover, k = `page:${e.workKey}:${W.step}`; if (!had) await V.db.setMeta(`mgl:${k}`, await cut(KEY.get(e.workKey))); await V.setCover(e.workKey, had ? null : k); return `${had ? 'his own cover off' : 'a page of it as its cover'} ${show(e)}`; }],
    pick: [2, async () => { const l = seenCards(); if (!l.length) return ''; const e = pick(l), had = V.chosenCover(e.work); await V.chooseCover(e.work, had ? null : { id: `${W.step}`, url: `https://own.example/${W.step}.jpg`, full: `https://own.example/${W.step}.jpg`, kept: true }, had ? undefined : await cut(KEY.get(e.workKey))); return `${had ? 'the one he picked off' : 'one picked in the covers viewer'} ${show(e)}`; }],
  };
  const LINE = Object.entries(OPS).flatMap(([k, [n]]) => Array(n).fill(k));

  /* ---------- what has to hold ---------- */
  async function look(where, el, w, bad, at = 'after') {
    const t = truth(w, at === 'at once' ? W.knew : W.learnt), x = await who(el), L = x?.[0] ?? null, ok = x ? x.replace('~', '') : null;
    // (One he chose while two works were one for the app stays with the other too when the app has lost that by itself: he never said that they are two, and no card has the one.)
    const his = !!x?.includes('*') && ![...t.its].some((M) => W.no.includes(pair(L, M))) && !cards().some((c) => letters(keysOn(c)).has(L)); if (L && !t.l.has(L) && !his) bad.push(`2 ${where}: ${x} stands there (${at}), it is ${[...t.l].join('')}`); if (L && ((t.hidden && at !== 'at once') || t.no.includes(L))) bad.push(`3 ${where}: ${x} stands there with the switch off (${at}), it is ${[...t.l].join('')}`); return { t, x, L, ok };
  }
  let rushed = false, free = false; const FREE = ['choose', 'pick', 'again', 'renew', 'adult'];
  /** (He said himself that it and E are one work, and E's page says that it is for adults: then a card without E may be shut too. And what was
   *  said of a card for adults goes along when it gets another key, though E may have left it in the same moment: `taint`.) */
  const shut = async (t) => { if (!t.card || on() || !W.learnt.includes('E')) return false; const l = new Set([...t.its].flatMap((L) => [BOOKS[L].key, refKey(BOOKS[L].ref)])); for (const k of l) for (const [a, b] of V.handLinks().same) if (a === k || b === k) l.add(a === k ? b : a); return (l.has(BOOKS.E.key) || keysOn(cards().find((c) => c.workKey === t.card)).some((k) => W.taint.includes(k))) && (await V.CO.copiesOf(keysOn(cards().find((c) => c.workKey === t.card)))).some((c) => c.note?.a || c.note?.x); };
  /** The one he chose for its card. (Taken off again it is something that was done to it too.) */
  const own = async (w) => { const { card } = truth(w), e = cards().find((c) => c.workKey === card); return card && [(await V.infoOf(card)).cover, e && keysOn(e).map((k) => V.chosenCover({ key: k, ids: {} })?.id).join()].join(); };
  async function step(name) { free = (rushed && free) || FREE.includes(name);
    const before = boxes.map((b) => ({ b, sig: truth(b.w).sig, img: b.el.querySelector('img'), src: b.el.querySelector('img')?.getAttribute('src'), ok: rushed ? null : b.ok, his: own(b.w) })), bad = [], allOf = (c) => [c.workKey, ...V.keysOf(c.work)], were = cards().map((c) => [c.workKey, allOf(c)]); changes = new Map(); bared = new Set(); const heard = asked.length; let done = ''; W.step++;
    try { done = await OPS[name][1](); } catch (e) { bad.push(`0 ${name} threw ${e?.stack ?? e}`); } if (!done && !bad.length) return null; W.log.push(done); const all = () => cards().map(show).join(' '); { const on = new Set(cards().map((c) => c.workKey)); for (const k of Object.keys(W.had)) if (!on.has(k)) delete W.had[k]; }
    for (const [k, l] of were) if ((letters(l).has('E') || W.taint.includes(k)) && !cards().some((c) => c.workKey === k)) for (const c of cards()) { const its = allOf(c); if (!its.includes(k) && its.some((x) => l.includes(x)) && !W.taint.includes(c.workKey)) W.taint.push(c.workKey); }
    // (At once: what stands there is never another's, not for a moment.)
    for (const b of boxes) await look(b.name, b.el, b.w, bad, 'at once'); if (rnd(3) === 0) { row.replaceChildren(); rushed = true; return { done, bad, all: all() }; } rushed = false; /* (Something else comes right behind it.) */
    row.replaceChildren(); const now = seenCards().map((e) => ({ el: box(e.work), w: e.work, name: `card ${show(e)}` })); await quiet(); W.knew = [...W.learnt]; const settled = W.net === 'on' && !W.wait;
    for (const b of [...boxes, ...now]) { const { t, L, ok, x } = await look(b.name, b.el, b.w, bad); b.ok = ok; b.veil = !!x?.includes('~'); if (!L && settled && !t.hidden && t.can && !bad.length) { /* (What stands there for a month is not asked for by itself: he comes back to it.) */ box(b.w); await quiet(); b.ok = (await who(b.el))?.replace('~', ''); if (!b.ok && !truth(b.w).hidden && !(await shut(truth(b.w)))) bad.push(`4 ${b.name}: empty, though there is a network and somebody has one of ${[...t.l].join('')}`); } void x; }
    // (The one who gave it is on its card still: that one stays, whatever was done, and without a network too.)
    if (!free && !bad.length) for (const b of now) { const was = W.had[b.w.key], t = truth(b.w); if (was && !was.includes('*') && !W.veiled[b.w.key] && W.by[b.w.key] && t.its.has(was) && keysOn(cards().find((c) => c.workKey === b.w.key)).includes(W.by[b.w.key]) && !t.hidden && !t.no.includes(was) && b.ok !== was && !b.ok?.includes('*') && !(await shut(t))) bad.push(`1 ${b.name}: ${b.ok} stands there, before ${was}, and that one is still on it`); }
    // (Nothing was done to its card: the same picture stands there all the time. That it is loaded once more, because another place
    //  asked for it, and takes its own place without a bare moment, is seen by nobody.)
    const same = (b, ok) => ok === b.ok && !bared.has(b.el) && asked.slice(heard).some((x) => x.startsWith('load'));
    if (!free) for (const { b, sig, img, src, ok, his } of before) if (ok && img && boxes.includes(b) && truth(b.w).card && truth(b.w).sig === sig && !truth(b.w).hidden && (changes.get(b.el) || b.el.querySelector('img')?.getAttribute('src') !== src) && !same(b, ok) && (await his) === (await own(b.w)) && !bad.length) bad.push(`1 ${b.name}: another picture, or none for a moment (${ok}, then ${b.ok}), though nothing was done to it`);
    // (Opened once more: all of them stand there, and nobody is asked.)
    if (rnd(3) === 0 && !bad.length) { asked.length = 0; row.replaceChildren(); const once = now.filter((b) => b.ok).map((b) => ({ ...b, el: box(b.w) })); await quiet(); for (const b of once) { const x = await who(b.el); if (x?.replace('~', '') !== b.ok) bad.push(`1 ${b.name}: opened again it shows ${x}, before ${b.ok}`); } if (asked.length) bad.push(`1 opened again: asked ${asked.join(', ')}`); }
    // (What was only in hand — its copy was let go with the card it stood on — need not be there tomorrow. One just put into the library is on the device.)
    row.replaceChildren(); const here = (await V.CO.copiesOf(now.map((b) => b.w.key))).filter((c) => c.b), lies = new Map(await Promise.all(here.map(async (c) => [c.key, letter(await createImageBitmap(c.b))]))), stood = now.filter((b) => b.ok && (lies.get(b.w.key) === b.ok || b.ok.includes('*'))); if (name === 'add' && settled && !bad.length) for (const b of now) if (done === `add ${KEY.get(b.w.key)}` && b.ok && !lies.has(b.w.key)) bad.push(`1 ${b.name}: ${b.ok} is not kept on the device`);
    W.had = Object.fromEntries(stood.map((b) => [b.w.key, b.ok])); W.his = Object.fromEntries(await Promise.all(stood.map(async (b) => [b.w.key, await own(b.w)]))); W.veiled = Object.fromEntries(now.filter((b) => b.veil).map((b) => [b.w.key, 1])); W.by = Object.fromEntries(here.map((c) => [c.key, c.note?.o ?? (c.note?.on?.length === 1 ? c.note.on[0] : undefined)])); W.then = Object.fromEntries(cards().map((c) => [c.workKey, keysOn(c)])); return { done, bad, all: all() };
  }
  /** (What stood on a card has to stand there tomorrow if the card has the one who gave it still; where nobody can tell, if it has all it had then.) */
  const stays = async ({ w }) => { const { key } = w, on = keysOn(cards().find((c) => c.workKey === key)); if (W.his?.[key] !== await own(w)) return false; if (W.had[key]?.includes('*')) return true; return W.by[key] ? on.includes(W.by[key]) : (W.then[key] ?? []).every((k) => on.includes(k)); };
  /** So many steps; stops at the first fault. */
  async function run(n) { const out = []; for (let i = 0; i < n; i++) { const r = await step(pick(LINE)); if (!r) continue; out.push(`${W.step}. ${r.done} → ${r.all}`); if (r.bad.length) return { log: out, bad: r.bad, steps: out.length }; } await quiet(); W.skew = X.skew; sessionStorage.setItem('world', JSON.stringify(W)); return { log: out, bad: [], steps: out.length }; }
  /** The app was closed and opened again, with a network or without: what stood there stands there again, and nobody is asked. */
  async function reopened(off) {
    const was = W.net, bad = []; if (off) W.net = 'off'; asked.length = 0; const l = seenCards().map((e) => ({ el: box(e.work), w: e.work, name: `card ${show(e)}` })); await quiet(); for (const b of l) { const { t, ok } = await look(b.name, b.el, b.w, bad, 'opened anew'), was = W.had[b.w.key]; if (was && (await stays(b)) && ok !== was && !t.hidden && !t.no.includes(was[0]) && !(await shut(t))) bad.push(`1 ${b.name}: the app opened anew${off ? ' without a network' : ''} it shows ${ok}, before ${was}`); }
    const had = (await Promise.all(l.map(async (b) => W.had[b.w.key] && stays(b)))).filter(Boolean).length; if (asked.length && had === l.length) bad.push(`1 the app opened anew: asked ${asked.join(', ')}`); row.replaceChildren(); W.net = was; if (off && was !== 'off') { window.dispatchEvent(new Event('online')); await quiet(); } return bad;
  }
  /** What a backup holds: his lists as they are, and a line for each work of the library — addresses, never a picture. */
  const keep = () => { W.skew = X.skew; sessionStorage.setItem('world', JSON.stringify(W)); }, its = () => Object.keys(localStorage).filter((k) => k.startsWith('kt.') && !k.startsWith('kt.tmp.'));
  async function backup() { const lines = []; for await (const l of V.BW.worksOut()) lines.push(l); const on = cards().flatMap(keysOn); W.snap = { kt: its().map((k) => [k, localStorage.getItem(k)]), lines: JSON.parse(JSON.stringify(lines)), taint: [...W.taint], no: [...W.no], learnt: W.learnt.filter((L) => on.includes(refKey(BOOKS[L].ref))) }; keep(); }
  /** … brought in on this device, or (`bare`) on a new one. The app is opened anew after it. */
  async function restore(bare) {
    const s = W.snap; if (!s) return false; for (const k of its()) localStorage.removeItem(k); if (bare) { for (const k of Object.keys(localStorage)) if (k.startsWith('kt.')) localStorage.removeItem(k); await stores((t, names) => { for (const n of names) t.objectStore(n).clear(); }); }
    for (const [k, v] of s.kt) localStorage.setItem(k, v); const mine = V.BW.keysNow(); for (const l of s.lines) await V.BW.workIn(l, mine); const l = [...s.learnt]; if (!bare) for (const L of W.learnt) if (!l.includes(L)) { if (await noted(L)) l.push(L); else W.forgot.push(L); } W.no = [...s.no]; W.learnt = l; W.taint = [...new Set([...s.taint, ...(bare ? [] : W.taint)])]; W.knew = [...W.learnt]; W.had = {}; W.veiled = {}; W.by = {}; W.then = {}; keep(); return true;
  }
  const stores = async (f) => { const [{ name }] = await indexedDB.databases(); await new Promise((res, rej) => { const q = indexedDB.open(name); q.onerror = () => rej(q.error); q.onsuccess = () => { const d = q.result, names = [...d.objectStoreNames], t = d.transaction(names, 'readwrite'); f(t, names); t.oncomplete = () => { d.close(); res(); }; t.onerror = () => rej(t.error); }; }); };
  /** The phone had the version before: nobody wrote down who gave a cover. A was joined with B and split by hand, and wears B's; C stands
   *  on one card with G and wears G's; D is as it should be; B was seen in a list. */
  async function old() {
    V.setAdult(true); for (const L of ['A', 'C', 'D']) V.addToLibrary({ ...work(L), cover: L === 'D' ? catOf(L) : L === 'A' ? srcOf('B') : srcOf('G') }); await V.addEntries(BOOKS.C.key, [ref('G')]); V.splitWorks(BOOKS.A.key, refKey(BOOKS.B.ref)); V.splitWorks(BOOKS.A.key, BOOKS.B.key); await quiet(300); await V.filler().flush();
    const k = Object.keys(localStorage).find((x) => x.startsWith('kt.manga.lib')), l = JSON.parse(localStorage.getItem(k)); l.v = 1; l.e[BOOKS.A.key].w.cover = srcOf('B'); l.e[BOOKS.C.key].w.cover = srcOf('G'); localStorage.setItem(k, JSON.stringify(l));
    const at = Date.now() - 864e5, none = W.seed % 8 === 5, note = (L, sig, cat) => ({ u: cat ? catOf(L) : srcOf(L), by: cat ?? 'src', ...(cat ? {} : { s: BOOKS[L].ref[0] }), w: 340, h: 510, at, sig });
    await stores((t) => { const m = t.objectStore('meta'), put = (key, L, sig, cat, loose) => { m.put(pic[L], `${loose ? 'mgp:s' : 'mgl'}:${key}`); if (none) m.delete(`mgl:note:${key}`); else m.put(note(L, sig, cat), `mgl:note:${key}`); }; m.delete(`mgl:work:${BOOKS.A.key}`); put(BOOKS.A.key, 'B', `7¦¦¦1¦1|/a,9|/b¦${srcOf('B')}`); put(BOOKS.C.key, 'G', `¦¦¦1¦5|/c,8|/g¦${srcOf('G')}`); put(BOOKS.D.key, 'D', `¦${MD}¦¦1¦1|/d¦${catOf('D')}`, 'md'); put(refKey(BOOKS.B.ref), 'B', `¦¦¦1¦9|/b¦${srcOf('B')}`, undefined, true); });
    await V.keep().set(`fill:${BOOKS.C.key}`, { c: [{ by: 'src', url: srcOf('G'), s: '8' }], at, next: at + 90 * 864e5, h: at + 7 * 864e5, y: 1, p: 1 });
    V.setAdult(false); W.no = ['AB']; W.had = { [BOOKS.C.key]: 'G', [BOOKS.D.key]: 'D' }; W.veiled = {}; W.net = 'on'; keep();
  }
  Object.assign(window, { backup, restore, old, start, run, reopened });
  document.body.append(shelf, row); eye.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
};

const EXPORTS = `export * from './views/manga/coverView'; export * from './manga/coverOf'; export { placeOf as placeAt } from './manga/coverOf'; export { setAdult, adultOn, mayShow } from './manga/policy'; export { hearSource } from './manga/rating'; export { db } from './db'; export * from './manga/library'; export { joinings, joinWorks, takeApart, tidyDoubles } from './manga/doubles'; export { setCover, infoOf } from './manga/known'; export { infosFor } from './manga/adopt'; export { chooseCover, chosenCover } from './manga/coverSet'; export { filler, useFiller, Filler } from './manga/fill'; export { keep } from './manga/keep'; export { sourceFacts } from './manga/facts'; export { keysOf } from './manga/works'; export { itsOf } from './manga/whose'; export * as TD from './manga/tidy'; export * as CO from './manga/covers'; export * as BW from './manga/backupWorks';`;
/** The app's own code for the page, out of `src`. */
async function bundle(esbuild, src) { const out = await esbuild.build({ stdin: { contents: EXPORTS, resolveDir: src, loader: 'ts' }, bundle: true, format: 'iife', globalName: 'V', platform: 'browser', target: ['es2022'], write: false, logLevel: 'error', loader: { '.woff2': 'empty', '.ttf': 'empty', '.woff': 'empty', '.otf': 'empty' } }); return out.outputFiles[0].text; }
// (All of them have room on the screen: nobody is asked for one that is out of sight.)
const HTML = '<!doctype html><meta charset=utf-8><style>.b{display:inline-block;width:60px;height:90px;overflow:hidden;vertical-align:top}.b img{width:100%;height:100%}</style><body><script src="/v.js"></script>';
/** A page of its own, with nothing in its store. `load()`: opened, or opened again. */
async function open(browser, js, seed, png, HERE, tell = () => undefined) {
  const ctx = await browser.newContext({ viewport: { width: 412, height: 915 } }); await ctx.addInitScript(HERE); await ctx.route('**/*', (r) => { const u = new URL(r.request().url()); return u.pathname === '/' ? r.fulfill({ contentType: 'text/html', body: HTML }) : u.pathname === '/v.js' ? r.fulfill({ contentType: 'text/javascript; charset=utf-8', body: js }) : r.abort(); });
  const page = await ctx.newPage(); page.on('pageerror', (e) => tell(String(e))); const pics = Object.fromEntries([...'ABCDEFG'].map((L, i) => [L, png((23 * i * 45) % 360).toString('base64')]));
  const load = async () => { await page.goto('http://127.0.0.1:7777/'); await page.evaluate(PAGE, pics); await page.evaluate((s) => start(s), seed); }; await load(); return { page, load, close: () => ctx.close() };
}
/** One seed: `rounds` times the app is opened, and each time so many steps. The first fault ends it. */
async function play(browser, js, seed, o, png, HERE) {
  const errs = [], w = await open(browser, js, seed, png, HERE, (e) => errs.push(e)); let steps = 0; const log = [];
  try {
    // (Some phones come from the version before; a backup is made early, and brought in at once or much later, on a new phone or on this one.)
    const was = seed % 4 === 1; if (was) { await w.page.evaluate(() => old()); log.push('— the version before —'); }
    for (let i = 0; i < o.rounds; i++) {
      if (i || was) {
        const [at, bare] = [[1, true], [2, false], [2, true]][seed % 3]; let name = 'opened anew'; if (i === at && await w.page.evaluate((b) => restore(b), bare)) name = `a backup brought in on ${bare ? 'a new' : 'this'} phone`;
        const off = (seed + i) % 2 === 0; await w.load(); const bad = await w.page.evaluate((x) => reopened(x), off); log.push(`— ${name}${off ? ', no network' : ''} —`); if (bad.length || errs.length) return { seed, steps, bad: [...bad, ...errs], log, errs };
      }
      const r = await w.page.evaluate((n) => run(n), o.steps); steps += r.steps; log.push(...r.log); if (r.bad.length || errs.length) return { seed, steps, bad: [...r.bad, ...errs], log, errs }; if (!i) await w.page.evaluate(() => backup());
    } return { seed, steps, bad: [], log, errs };
  } catch (e) { return { seed, steps, bad: [`0 ${e}`], log, errs }; } finally { await w.close().catch(() => undefined); }
}
module.exports = { bundle, play };
