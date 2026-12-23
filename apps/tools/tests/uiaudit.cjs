// UIHUNT2's hunt kinds, from outside the page. ONE implementation: the in-page rules are the audit function of
// tests/sizewalk.cjs (its «10 hunt» part, cfg.hunt), taken out of that file's text here as tests/gapcheck.cjs does; this
// helper adds what needs the browser from outside: scrolling each scroller under its header first (scroll-cut), the
// phone's navigation area simulated (safe-area, --safe-bottom 0 and 34 px), the sliders read from the screen's pixels
// (slider-fill), a stub shell, and the long-string pseudo-locale (every label padded by 40 %, tests only).
//   const A = require('./uiaudit.cjs');
//   const found = await A.run(page, { pc, rtl, scope?, kinds? });   // [{ kind, ctl, info }]
//   const bad = await A.sliders(page, { scope?, drag? });           // [«slider | state | numbers»]
const fs = require('node:fs'); const path = require('node:path'); const zlib = require('node:zlib');
const SRC = fs.readFileSync(path.join(__dirname, 'sizewalk.cjs'), 'utf8');
const a = SRC.indexOf('function audit(cfg) {\n'); const b = SRC.indexOf('\n}\n', SRC.indexOf('  // positions for the mirror check', a));
if (a < 0 || b < a) throw new Error('uiaudit: sizewalk.cjs no longer has the audit function shape');
const AUDIT = SRC.slice(a, b + 2);
const KINDS = ['overflow-label', 'off-screen', 'slider-fill', 'stacked-sheets', 'stray-text', 'truncated-title', 'scroll-cut', 'contrast', 'tiny-text', 'unequal-row', 'missing-label', 'empty-icon', 'rtl-mirror', 'safe-area', 'dead-area', 'misaligned-grid', 'row-misaligned'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.webm': 'video/webm', '.webmanifest': 'application/manifest+json' };
const mime = (f) => MIME[path.extname(f)] || 'application/octet-stream';

/** The in-page kinds for what is on the page now (cfg as sizewalk's audit; kinds narrows them). */
async function audit(p, o, kinds) {
  const cfg = { min: o.pc ? 40 : 48, rtl: !!o.rtl, dom: false, scope: o.scope || '', hunt: true, kinds, inset: o.inset || 0 };
  const res = await p.evaluate(`(${AUDIT})(${JSON.stringify(cfg)})`);
  return res.out.filter((f) => KINDS.includes(f.rule)).map((f) => ({ kind: f.rule, ctl: f.ctl, info: f.info }));
}
/** Waits until what fades and slides has come to rest (one that runs on for ever, a spinner, is not waited for; 3 s at
 *  the most): a colour or a place on its way is not what the reader is left with. */
async function rests(p) { const go = Date.now(); while (Date.now() - go < 3000 && await p.evaluate(() => document.getAnimations().some((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity))) await sleep(40); }
/** Every hunt kind but slider-fill: scrollers under a header scrolled a little first, the inset pass at 34 px. */
async function run(p, o = {}) {
  const want = (o.kinds || KINDS).filter((k) => k !== 'slider-fill');
  await rests(p); const moved = want.includes('scroll-cut') ? await p.evaluate((scope) => { const out = []; for (const sc of document.querySelectorAll('*')) { if (scope && !sc.closest(scope)) continue; const s = getComputedStyle(sc); if (!/(auto|scroll)/.test(s.overflowY) || sc.scrollHeight <= sc.clientHeight + 40 || sc.scrollTop > 0) continue; const hd = sc.previousElementSibling; if (!hd) continue; const r = sc.getBoundingClientRect(); if (r.height < 40 || Math.abs(hd.getBoundingClientRect().bottom - r.top) > 2) continue; sc.scrollTop = 60; out.push(sc); } window.__uiMoved = out; return out.length; }, o.scope || '') : 0;
  if (moved) { await sleep(220); await rests(p); }
  const found = await audit(p, o, want.filter((k) => k !== 'safe-area'));
  if (moved) await p.evaluate(() => { for (const sc of window.__uiMoved || []) sc.scrollTop = 0; });
  if (want.includes('safe-area') && !o.pc) {
    await p.evaluate(() => document.documentElement.style.setProperty('--safe-bottom', '34px')); await sleep(150);
    found.push(...await audit(p, { ...o, inset: 34 }, ['safe-area']));
    await p.evaluate(() => document.documentElement.style.removeProperty('--safe-bottom')); await sleep(60);
  }
  return found;
}
const stacked = (p) => audit(p, {}, ['stacked-sheets']);

// ---- the screen's pixels (a PNG of the slider's box)
function decodePng(buf) {
  let o = 8; let w = 0, h = 0, ct = 0; const idat = [];
  while (o < buf.length) { const len = buf.readUInt32BE(o); const type = buf.toString('ascii', o + 4, o + 8); const d = buf.subarray(o + 8, o + 8 + len); if (type === 'IHDR') { w = d.readUInt32BE(0); h = d.readUInt32BE(4); ct = d[9]; } else if (type === 'IDAT') idat.push(d); o += 12 + len; }
  const bpp = ct === 6 ? 4 : 3; const raw = zlib.inflateSync(Buffer.concat(idat)); const st = w * bpp; const px = Buffer.alloc(w * h * bpp);
  for (let y = 0; y < h; y++) { const f = raw[y * (st + 1)]; for (let x = 0; x < st; x++) { const v = raw[y * (st + 1) + 1 + x]; const A = x >= bpp ? px[y * st + x - bpp] : 0; const B = y ? px[(y - 1) * st + x] : 0; const C = x >= bpp && y ? px[(y - 1) * st + x - bpp] : 0; let r;
    if (f === 0) r = v; else if (f === 1) r = v + A; else if (f === 2) r = v + B; else if (f === 3) r = v + ((A + B) >> 1); else { const pp = A + B - C; const pa = Math.abs(pp - A), pb = Math.abs(pp - B), pc = Math.abs(pp - C); r = v + (pa <= pb && pa <= pc ? A : pb <= pc ? B : C); } px[y * st + x] = r & 255; } }
  return { w, h, at: (x, y) => { const i = (y * w + x) * bpp; return [px[i], px[i + 1], px[i + 2]]; } };
}
const dist = (c, d) => Math.abs(c[0] - d[0]) + Math.abs(c[1] - d[1]) + Math.abs(c[2] - d[2]);
/** Reads one slider on the screen: the thumb's centre (the tall bar above the track) and, beside it, which side shows
 *  the fill (colour F) and which the rest (colour R). */
async function readSlider(p, box) {
  const img = decodePng(await p.screenshot({ clip: box })); const yc = Math.floor(img.h / 2); const yt = Math.max(0, yc - 11);
  const bg = img.at(0, yt); const cols = []; for (let x = 0; x < img.w; x++) if (dist(img.at(x, yt), bg) > 60) cols.push(x);
  if (!cols.length) return { img, yc, T: null };
  // (the thumb: the tightest run of changed columns at that height)
  const runs = []; for (const x of cols) { const r = runs[runs.length - 1]; if (r && x - r[1] <= 1) r[1] = x; else runs.push([x, x]); } const wide = runs.filter((r) => r[1] - r[0] >= 2); const th = (wide.length ? wide : runs).sort((u, v) => (u[1] - u[0]) - (v[1] - v[0]))[0];
  return { img, yc, T: (th[0] + th[1]) / 2, half: (th[1] - th[0]) / 2 + 1 };
}
function judge(rd, F, R, rtl, f, lo = 0, hi = Infinity) {
  if (rd.T === null) return 'thumb not found';
  const { img, yc, T } = rd; const zone = rd.half + 7; const kind = (x) => { if (x < lo || x >= hi) return ''; const c = img.at(x, yc); const dF = dist(c, F), dR = dist(c, R), dFR = dist(F, R); if (dFR < 30) return ''; return dF < dFR * 0.35 ? 'F' : dR < dFR * 0.35 ? 'R' : ''; };
  const before = rtl ? 'R' : 'F', after = rtl ? 'F' : 'R'; let wrongL = null, wrongR = null;
  for (let x = Math.floor(T - zone); x >= 0; x--) { const k = kind(x); if (k && k !== before && !(f <= 0.001 && !rtl) && !(f >= 0.999 && rtl)) { wrongL = x; break; } if (k === before) break; }
  for (let x = Math.ceil(T + zone); x < img.w; x++) { const k = kind(x); if (k && k !== after && !(f >= 0.999 && !rtl) && !(f <= 0.001 && rtl)) { wrongR = x; break; } if (k === after) break; }
  // (and nothing of the wrong colour further along either side, ± 2 px)
  let lastF = -1, firstR = img.w; for (let x = 0; x < img.w; x++) { if (Math.abs(x - T) <= zone + 2) continue; const k = kind(x); if (k === (rtl ? 'R' : 'F')) lastF = x; }
  for (let x = img.w - 1; x >= 0; x--) { if (Math.abs(x - T) <= zone + 2) continue; const k = kind(x); if (k === (rtl ? 'F' : 'R')) firstR = x; }
  if (wrongL !== null || wrongR !== null || lastF > T + zone + 2 || firstR < T - zone - 2) return `fill ends at ${rtl ? firstR : lastF} px, thumb centre at ${T.toFixed(1)} px (track ${img.w} px)`;
  return '';
}
/** slider-fill: every visible slider (input[type=range]) in scope, at first paint, min / 30 % / max set by the program, and
 *  after a pointer drag: the fill ends at the thumb's centre. Returns findings. */
async function sliders(p, o = {}) {
  // (A slider in a closed <details> is laid out but not shown: not read. One still off the screen after scrolling into view: reported, not read.)
  const out = []; const n = await p.evaluate((scope) => { const all = [...document.querySelectorAll('input[type=range]')].filter((e) => (!scope || e.closest(scope)) && e.getBoundingClientRect().width > 20 && !e.closest('details:not([open])') && (!e.checkVisibility || e.checkVisibility())); all.forEach((e, i) => { e.dataset.uiSl = String(i); }); return all.length; }, o.scope || '');
  for (let i = 0; i < n; i++) {
    const info = await p.evaluate((i) => { const e = document.querySelector(`[data-ui-sl="${i}"]`); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); const lab = (e.getAttribute('aria-label') || e.closest('label, .field, .row')?.textContent || '').trim().slice(0, 30); const v = (n) => Number(n); const cs2 = getComputedStyle(e); return { pl: parseFloat(cs2.paddingLeft) + parseFloat(cs2.borderLeftWidth), pr: parseFloat(cs2.paddingRight) + parseFloat(cs2.borderRightWidth), x: r.left, y: r.top, w: r.width, h: r.height, rtl: getComputedStyle(e).direction === 'rtl', vertical: !getComputedStyle(e).writingMode.startsWith('horizontal'), lab, min: v(e.min || 0), max: v(e.max || 100), val: v(e.value), shown: getComputedStyle(e).visibility !== 'hidden' }; }, i);
    if (info.vertical || !info.shown || info.h < 8) continue; await sleep(120);
    // (the box reaches 10 px past the track on each side: the colour there is the ground the thumb is told from)
    const pad = Math.min(10, Math.max(0, info.x)); const box = { x: info.x - pad, y: Math.max(0, info.y + info.h / 2 - 20), width: Math.min(info.w + pad + 10, 4000), height: 40 };
    const name = `slider «${info.lab}»`; const vh = await p.evaluate(() => innerHeight); if (info.y + info.h / 2 < 0 || info.y + info.h / 2 > vh) { out.push({ kind: 'slider-fill', ctl: name, info: `off the screen after scrolling into view (y ${Math.round(info.y)})` }); continue; } const f0 = info.max > info.min ? (info.val - info.min) / (info.max - info.min) : 0;
    const first = await readSlider(p, box);
    const set = async (v) => { await p.evaluate(([i, v]) => { const e = document.querySelector(`[data-ui-sl="${i}"]`); e.value = String(v); }, [i, v]); await sleep(120); return readSlider(p, box); };
    const lo = await set(info.min), hi = await set(info.max);
    const yc = lo.yc; const tw = info.w - info.pl - info.pr, t0 = pad + info.pl; const F = hi.img.at(Math.floor(t0 + (info.rtl ? tw * 0.75 : tw * 0.25)), yc), R = lo.img.at(Math.floor(t0 + (info.rtl ? tw * 0.25 : tw * 0.75)), yc);
    const st = [['first paint', first, f0], ['min', lo, 0], ['max', hi, 1]];
    const v30 = info.min + (info.max - info.min) * 0.3; st.push(['30 %', await set(v30), 0.3]);
    if (o.shot) await o.shot(i + '-30');
    if (o.drag) { const t = await set(info.min + (info.max - info.min) * 0.3); if (t.T !== null) { const sx = box.x + t.T, sy = box.y + 20; const ex = info.x + (info.rtl ? 0.3 : 0.7) * info.w; await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move((sx + ex) / 2, sy, { steps: 4 }); const mid = await readSlider(p, box); await p.mouse.move(ex, sy, { steps: 4 }); const dur = await readSlider(p, box); await p.mouse.up(); await sleep(150); const after = await readSlider(p, box); const fv = await p.evaluate((i) => { const e = document.querySelector(`[data-ui-sl="${i}"]`); return (Number(e.value) - Number(e.min || 0)) / (Number(e.max || 100) - Number(e.min || 0)); }, i); st.push(['while dragging', mid, -1], ['dragged', dur, fv], ['after the drag', after, fv]); } }
    for (const [what, rd, f] of st) { const j = judge(rd, F, R, info.rtl, f, Math.ceil(pad + info.pl), Math.floor(pad + info.w - info.pr)); if (j) out.push({ kind: 'slider-fill', ctl: name, info: `${what}: ${j}` }); }
    await p.evaluate(([i, v]) => { const e = document.querySelector(`[data-ui-sl="${i}"]`); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); }, [i, info.val]);
    if (o.shot && i === n - 1) await o.shot('restored');
  }
  return out;
}

/** The stub shell: a phone (Capacitor, the in-app mpv) or a computer (the desktop bridge), the language, the add-ons on. */
async function stubShell(ctx, o) {
  await ctx.addInitScript(([pc, l, base, theme]) => {
    if (pc) { localStorage.setItem('kt.pc.starter', '1'); window.kurokawaTools = new Proxy({ platform: 'desktop', available: true, os: 'linux', list: async () => [], onTasks: () => () => {}, siblings: async () => [], ffprobe: async () => ({ streams: [] }) }, { get: (t, x) => (x in t ? t[x] : x === 'then' || x === 'http' ? undefined : /^on[A-Z]/.test(String(x)) ? () => () => {} : async () => undefined) }); }
    else {
      const listeners = {}; window.__emit = (ev, d) => (listeners[ev] || []).forEach((f) => f(d));
      const plugin = new Proxy({ addListener: async (ev, fn) => { (listeners[ev] = listeners[ev] || []).push(fn); return { remove: () => undefined }; }, list: async () => ({ tasks: [] }), defaultDir: async () => ({ dir: '/storage/emulated/0/Download/Kurokawa' }),
        packStatus: async () => ({ python: { version: null, size: 0 }, ffmpeg: { version: '1', size: 1 }, mpv: { version: 'm1', size: 1 }, abi: 'arm64-v8a' }), mpvAvailable: async () => ({ available: true }), mpvOpen: async () => undefined, mpvSet: async () => undefined, mpvCommand: async () => undefined, mpvClose: async () => undefined,
        siblings: async () => ({ paths: [] }), ffprobe: async () => ({ json: '{"streams":[]}' }), localUrl: async () => ({ url: `${base}/media/clip.webm` }) },
      { get: (t, x) => (x in t ? t[x] : x === 'then' || x === 'httpRequest' ? undefined : async () => ({})) });
      window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] };
    }
    if (!sessionStorage.getItem('ui-seeded')) { sessionStorage.setItem('ui-seeded', '1'); localStorage.setItem('kr.lang', l); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.player.hint', '1'); localStorage.setItem('kt.player', JSON.stringify({ autoSubs: false, resume: 'never', controlsTimeout: 600 })); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files', 'video', 'subtitles'], lang: l, uiMode: theme || 'dark', playerWith: 'app', playerPauseOverlay: false, subLangs: ['en'] })); }
  }, [!!o.pc, o.lang, o.base, o.theme]);
}

/** The long-string pseudo-locale (tests only, not a shipped language): every text the page shows grows by 40 % — words
 *  of the script in use added at its end — as it arrives, so a label that only just fits in English overflows here. */
async function longStrings(ctx, lang) {
  await ctx.addInitScript((ar) => {
    const done = new WeakSet(); const mine = new WeakMap(); const pad = ar ? 'ببببب' : 'xxxxx';
    const grow = (n) => { if (done.has(n)) return; const s = n.textContent; const pe = n.parentElement; if (!pe || pe.closest('script, style, textarea, svg, [contenteditable], .kt-subs, .kt-sub-box, code, pre, .rail-name, [translate=no]') || !/\p{L}{2}/u.test(s)) { done.add(n); return; } const extra = Math.ceil(s.trim().length * 0.4); if (extra < 1) { done.add(n); return; } let add = ''; while (add.length < extra) add += (add ? ' ' : ' ') + pad.slice(0, Math.min(5, extra - add.length)); done.add(n); n.textContent = s.replace(/\s*$/, (m) => add + m); mine.set(n, n.textContent); };
    const walk = (root) => { if (root.nodeType === 3) { grow(root); return; } const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) grow(x); };
    new MutationObserver((ms) => { for (const m of ms) { if (m.type === 'characterData') { if (mine.get(m.target) === m.target.textContent) continue; done.delete(m.target); grow(m.target); } else m.addedNodes.forEach(walk); } }).observe(document, { childList: true, subtree: true, characterData: true });
  }, lang === 'ar');
}

/** Findings as table rows for the findings file. */
const row = (f, view, size, lang, theme) => `| ${f.kind} | ${view} | ${size} | ${lang} | ${theme} | ${String(f.ctl).replace(/\|/g, '/')} | ${String(f.info).replace(/\|/g, '/')} |`;
module.exports = { run, audit, stacked, sliders, stubShell, longStrings, mime, row, KINDS, decodePng };
