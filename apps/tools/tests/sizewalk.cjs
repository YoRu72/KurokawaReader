// node tests/sizewalk.cjs <pc|p360|p412|all> [en|ar] [--theme dark|light] [--menu panel|rail] [--part views|settings] [--only <view>] [--dead] [--list] [--shots <dir>]
// The UI audit walker: opens EVERY view of the app (and the sheets / menus a view opens with its own buttons) with made-up
// fixture data (nothing real is reached: the catalogue, AniList and the pictures are answered here, everything else is
// refused), at a computer 1280x800 (mouse and keys), a phone 360x800 and a phone 412x915, in English and Arabic, dark and
// light, and checks every visible interactive control for
//   1 size      target at least 40 px (computer) / 48 px (phone) each way (a hit area drawn by ::before/::after counts);
//   2 touch     no two controls side by side or stacked closer than 8 px (border boxes, a kissing pill counts), a corner
//               to corner pair 4 px; «overlap» two boxes that cross; «stagger» two controls stacked in one row that share
//               neither edge (> 2 px); controls made to join are declared (.segmented, tabs, .kt-join) and skipped;
//   3 text      no text clipped or overflowing its control, no label wrapped inside a button, no name of the menu (bottom
//               bar, side rail) cut short by an ellipsis or a line clamp («TV & Mov…»);
//   4 group     buttons of one row that form a group have equal widths;
//   5 native    no native spinner / progress / meter, no checkbox (switches only; a radio is the single choice of a pick list), no number spinner arrows;
//   6 colour    no yellow / amber / orange in the computed text, border, background, outline, shadow, fill or stroke;
//   7 rtl       text-align never pinned left/right in Arabic, and what sits to one side in English sits to the other in Arabic
//               (read from the English run's snapshot in the temp folder, so run `en` before `ar`);
//   8 loading   two seconds after the fixtures answered nothing is left loading (spinner, skeleton, busy, indeterminate
//               bar), and (--dead) no button of the listed views is dead (a click changes state, route, a sheet or a toast).
//   9 crash     a view that opened on the crash screen is a finding (its controls were never there to audit).
// --part views|settings: one half of the walk (every view but Settings / Settings' sections and the Player sub-groups), so
// each release-chain entry stays inside the runner's time per test; the halves together are the whole walk.
// --menu: the computer's menu style (Settings → Appearance → Menu style): «panel» (the default) or «rail» (the floating
// rail); the snapshot for the mirror check is kept per style.
// Findings print as «view | control | rule | sizes». A fault left on purpose goes in EXEMPT with its reason.
const { chromium } = require('playwright'); const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os');
const F = require('./homefix.cjs');
const argv = process.argv.slice(2); const flag = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : ''; };
const PLATS = { pc: { w: 1280, h: 800, pc: true, min: 40 }, p360: { w: 360, h: 800, pc: false, min: 48 }, p412: { w: 412, h: 915, pc: false, min: 48 } };
const platArg = argv.find((a) => PLATS[a] || a === 'all') || 'all'; const PL = platArg === 'all' ? Object.keys(PLATS) : [platArg];
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const THEMES = flag('--theme') ? [flag('--theme')] : ['dark', 'light'];
const MENU = flag('--menu') === 'rail' ? 'rail' : 'panel'; const ONLY = flag('--only'); const PART = flag('--part'); const DEAD = argv.includes('--dead'); const SHOTS = flag('--shots'); const SNAP = os.tmpdir();
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1500000).unref();

// rule|view-prefix|control-prefix -> reason [, the platforms it holds for]. Keep this list short and honest.
const EXEMPT = [
  ['size', '', 'a.inline', 'an inline text link inside a sentence (WCAG 2.5.8 allows it)'],
  ['size', '', 'button.dc-dot', 'the phone\'s classic hero (P03 restored it as it was): its dots mark a swiped carousel, 14 px apart — a full-size target each needs the phone redesign the owner previews first (P05); the computer\'s dots are full-size (styles/pclayout.css) and still checked', /^p\d/],
  ['dead', 'subs', 'button «Subtitle workshop»', 'asks the shell\'s own file picker for a subtitle first (the fixture\'s shell is a stub that picks nothing); tests/subs.cjs covers the workshop'],
  ['dead', '', 'button «Open the browser»', 'opens the app\'s browser window outside the page: the fixture\'s shell is a stub, so nothing here changes (tests/browsewalk.cjs covers it)'],
  ['loading', 'files', 'div.spinner', 'the fixture has no storage to list: the page waits for the host and shows its own «still reading» card with Try again after 8 s (tests/filesstable.cjs); not a stuck page'],
  ['rtl', 'anime-entry', 'button.btn.text.small', 'the «Sign in» text button inside a wrapping sentence: the Arabic sentence breaks at another word, so the button ends its second line where the English one began it (a width effect, not hard-coded left/right)'],
  ['rtl', 'anime-search', 'button.btn.tonal.small', 'a wrapping row: the longer Arabic label moves the filter button to the next line, where it still starts at the right edge (a width effect, not hard-coded left/right)'],
];

const PLAYER_SUBS = ['playback', 'skipping', 'decoding', 'sound', 'subtitles', 'while', 'shortcuts'];
// (Every card of Settings, as the page lists them — GAP1 found ten never walked: AniList, Sync, Streaming, Library,
// Appearance, Notifications, Battery, aria2, Anime, TV.)
const SETTINGS = ['general', 'anilist', 'sync', 'episodes', 'streaming', 'library', 'appearance', 'notifications', 'downloads', 'connection', 'sounds', 'player', 'battery', 'sublangs', 'video', 'models', 'antivirus', 'privacy', 'aria2', 'addons', 'anime', 'tv', 'storage', 'backup', 'apps', 'updates', 'about'];
const VIEWS = [
  ['downloads', '#/'], ['downloads-task', '#/task/a'], ['downloads-add', '#/add'], ['search', '#/search?q=glass'], ['addons', '#/addons'],
  ['anime-discover', '#/anime?tab=discover'], ['anime-search', '#/anime?tab=search'], ['anime-schedule', '#/anime?tab=schedule'], ['anime-season', '#/anime?tab=season'], ['anime-entry', '#/anime/101'], ['anime-studio', '#/anime/studio/7?name=Studio%20Seven'],
  ['subs', '#/subs'], ['subs-q', '#/subs?q=glass'],
  ['tv-discover', '#/tv?tab=discover'], ['tv-browse', '#/tv?tab=browse'], ['tv-schedule', '#/tv?tab=schedule'], ['tv-search', '#/tv?tab=search&q=glass'], ['tv-watchlist', '#/tv?tab=watchlist'], ['tv-title', '#/tv/series/tt3000001'], ['tv-movie', '#/tv/movie/tt3100007'],
  ['videos', '#/videos'], ['files', '#/files'], ['screen', '#/screen'], ['capture', '#/capture'], ['capture-link', '#/capture?link=' + encodeURIComponent('https://sky.walk.test/profile/mira.walk.test/post/p1')], ['battery', '#/battery'], ['courses', '#/courses'],
  // (Every section of Settings on a phone too — the section's own card opens —, and the Player section's folded
  // sub-groups one by one: a computer folds each open under its heading, a phone goes into one at a time.)
  ...SETTINGS.map((s) => ['settings-' + s, '#/settings/' + s]),
  // (Sheets that Settings opens from its rows, audited open: the profiles, a new profile, the collections, the speed test.)
  ['settings-library>profiles', '#/settings/library', `document.querySelector('.prof-manage-btn')?.click()`],
  ['settings-library>profile-new', '#/settings/library', `(async () => { document.querySelector('.prof-manage-btn')?.click(); await new Promise((r) => setTimeout(r, 600)); document.querySelector('.sheet .prof-add')?.click(); })()`],
  ['settings-library>collections', '#/settings/library', `document.querySelector('.col-manage-btn')?.click()`],
  ['settings-downloads>speedtest', '#/settings/downloads', `document.querySelector('.speed-btn')?.click()`],
  ...PLAYER_SUBS.map((g) => ['settings-player-' + g, '#/settings/player', `{ const s = document.querySelector('.set-subs'); s?.querySelectorAll('.set-sub.open').forEach((x) => { if (x.dataset.sub !== '${g}' && s.classList.contains('pc')) x.querySelector('.set-sub-head').click(); }); s?.__open?.('${g}'); }`]),
];
// buttons that open a sheet / menu / dialog of the view: clicked in turn, the sheet audited as its own view
const TRIGGERS = [['.fab, .rail-fab', 'fab'], ['.pick-btn', 'picker'], ['button[aria-haspopup]', 'menu'], ['.topbar .icon-btn:not([data-icon="back"])', 'topbar-button'], ['.dc-hero-btn, .more-btn', 'hero-button']];

/** Runs in the page: returns [{ rule, ctl, info }]. */
function audit(cfg) {
  const out = []; const min = cfg.min; const vw = document.documentElement.clientWidth; const rtl = cfg.rtl;
  const add = (rule, e, info) => out.push({ rule, ctl: sig(e), info: (info || '') + (cfg.dom ? ' DOM ' + (e.parentElement || e).outerHTML.replace(/\s+/g, ' ').slice(0, 260) : '') });
  const sig = (e) => { let s = e.tagName.toLowerCase(); const c = [...e.classList].slice(0, 3).join('.'); if (c) s += '.' + c; if (e.id) s += '#' + e.id; const tx = ((e.getAttribute && (e.getAttribute('aria-label') || e.getAttribute('title'))) || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40); return s + (tx ? ` «${tx}»` : ''); };
  const cs = (e, p) => getComputedStyle(e, p);
  const shown = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let a = e; a && a !== document.documentElement; a = a.parentElement) { const s = cs(a); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0 || a.hidden || a.inert) return false; if (a.parentElement && a.parentElement.tagName === 'DETAILS' && !a.parentElement.open && a.tagName !== 'SUMMARY') return false; } return true; };
  const all = [...document.body.querySelectorAll('*')].filter((e) => !e.closest('svg') || e.tagName === 'svg').filter(shown);
  // ---- controls
  const SEL = 'button, a[href], select, textarea, input, summary, [role=button], [role=tab], [role=switch], [role=slider], [role=menuitem], [role=option], [role=link], [role=checkbox], [role=radio], [tabindex]:not([tabindex="-1"])';
  const targetOf = (e) => { if (e.tagName === 'INPUT' && /^(checkbox|radio)$/.test(e.type)) return e.closest('label') || e; return e; };
  const seen = new Set(); const ctls = [];
  for (const e of all) { if (!e.matches(SEL)) continue; if (e.tagName === 'INPUT' && e.type === 'hidden') continue; if (e.closest('.scrim, .sheet-scrim') === e) continue; const t = targetOf(e); if (seen.has(t) || !shown(t)) continue; seen.add(t); ctls.push({ e, t }); }
  const clipX = (t) => { const r = t.getBoundingClientRect(); for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (s.overflowX !== 'visible') { const b = a.getBoundingClientRect(); const ov = Math.min(r.right, b.right) - Math.max(r.left, b.left); if (ov < r.width * 0.5) return true; } } return false; };
  const hit = (t) => { const r = t.getBoundingClientRect(); let L = r.left, R = r.right, T = r.top, B = r.bottom; for (const p of ['::before', '::after']) { const s = cs(t, p); if (s.content === 'none' || s.position !== 'absolute') continue; const w = parseFloat(s.width), h = parseFloat(s.height); if (!(w > 0 && h > 0)) continue; const l = r.left + parseFloat(s.left || 0), tp = r.top + parseFloat(s.top || 0); L = Math.min(L, l); T = Math.min(T, tp); R = Math.max(R, l + w); B = Math.max(B, tp + h); } return { w: R - L, h: B - T }; };
  const inlineLink = (e) => e.tagName === 'A' && !e.matches('.btn, .chip') && !!e.closest('p, li, small, .hint, .note, .src, dd, td') && !!(e.parentElement && [...e.parentElement.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()));
  const fixedOf = (t) => { for (let a = t; a && a !== document.body; a = a.parentElement) { const p = cs(a).position; if (p === 'fixed' || p === 'sticky') return a; } return null; };
  const stuck = (a) => !!a && cs(a).position === 'sticky';
  // (A sheet, dialog or menu that is open takes every touch: only its own controls count; so does anything laid over a control.)
  const MODAL = '.sheet, [role=dialog], [role=menu], [role=listbox].popup, .dialog, .popover, .menu'; const modals = [...document.querySelectorAll(MODAL)].filter(shown); const top = modals.length ? modals[modals.length - 1] : null;
  const covered = (t) => { const r = t.getBoundingClientRect(); const x = Math.min(vw - 1, Math.max(0, r.left + r.width / 2)), y = r.top + r.height / 2; if (y < 0 || y > innerHeight) return false; const at = document.elementFromPoint(x, y); return !!at && !(t.contains(at) || at.contains(t)); };
  const hScroll = (t) => { for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (/(auto|scroll)/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1) return true; } return false; };
  const edgeClipped = (t) => { const r = t.getBoundingClientRect(); for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (s.overflowY !== 'visible' || s.overflowX !== 'visible') { const b = a.getBoundingClientRect(); const inside = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top); if (inside > 0 && inside < r.height - 1) return true; } } return false; };
  // (A control scrolled out of its own scroller sits behind whatever is laid over that scroller — a sheet's footer — : not a touch.)
  const awayFrom = (t) => { const r = t.getBoundingClientRect(); for (let a = t.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (/(auto|scroll)/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) { const b = a.getBoundingClientRect(); if (r.top >= b.bottom - 1 || r.bottom <= b.top + 1) return a; } } return null; };
  const live = ctls.filter(({ t }) => !clipX(t) && (!top || top.contains(t)) && !covered(t) && (!cfg.scope || !!t.closest(cfg.scope))); // (cfg.scope: gapcheck.cjs audits one floating surface by itself)
  // 1 size
  for (const { e, t } of live) { if (inlineLink(e) || e.matches('input[type=range]') && false) continue; const r = t.getBoundingClientRect(); const hb = hit(t); const w = Math.max(r.width, hb.w), h = Math.max(r.height, hb.h); const tgt = e.matches('input[type=range]') ? { w, h: Math.max(h, 0) } : { w, h }; if (tgt.w < min - 0.5 || tgt.h < min - 0.5) add('size', t, `${Math.round(tgt.w)}x${Math.round(tgt.h)} < ${min}`); }
  // 2 touch / overlap / stagger — every pair of controls side by side or stacked (border boxes within 24 px in one axis and
  // overlapping in the other) keeps at least 8 px between them: a rounded pill that kisses its neighbour touches. A corner
  // to corner pair keeps 4 px. Two boxes that cross are an «overlap». Controls stacked in one row (.row, .switch-row,
  // .field) share their start or their end edge: more than 2 px off is a «stagger». Made to join, so skipped: the controls
  // of one declared group (SEG — a segmented control, tabs, the menu — or an explicit .kt-join, e.g. an input with its
  // attached button), and two rows of one list (ROWLIKE: a whole row is the target, a divider parts them).
  const SEG = '.seg, .segmented, [role=tablist], .bottom-nav, .nav-rail, .pill-nav, .tabs, .kt-join';
  const ROWLIKE = 'label.row, label.switch-row, .switch-row, [role=menuitem], [role=menuitemradio], [role=option], .list-row';
  // (A card that is one big button may carry its own corner actions laid on top of it — a theme card's «Customise» and
  // «Download pictures» —: declared here, such a button inside the box it is laid on is not an overlap.)
  const OVERLAY = '.tg-edit, .tg-act';
  const inside = (P, Q) => Q.left >= P.left - 0.5 && Q.right <= P.right + 0.5 && Q.top >= P.top - 0.5 && Q.bottom <= P.bottom + 0.5;
  const GAP = 8, NEAR = 24; const r1 = (x) => Math.round(x * 10) / 10;
  const meta = live.map(({ t }) => ({ t, R: t.getBoundingClientRect(), clipped: edgeClipped(t), away: awayFrom(t), fixed: fixedOf(t), seg: t.closest(SEG), row: t.matches(ROWLIKE), line: t.parentElement && t.parentElement.closest('.row, .switch-row, .field') }));
  // (A stack is one control per line: a control with a neighbour beside it in the same box is part of a flow — a wrapped
  // row of buttons — and its edges are the flow's business, not a stagger.)
  const alone = (m) => !meta.some((o) => o !== m && o.t.parentElement === m.t.parentElement && Math.max(o.R.top - m.R.bottom, m.R.top - o.R.bottom) < 0);
  const nca = (a, b) => { let x = a.parentElement; while (x && !x.contains(b)) x = x.parentElement; return x ? sig(x).replace(/ «.*$/, '') : 'body'; };
  for (let i = 0; i < meta.length; i++) for (let j = i + 1; j < meta.length; j++) {
    const ma = meta[i], mb = meta[j]; const a = ma.t, b = mb.t; if (a.contains(b) || b.contains(a)) continue; if (ma.clipped || mb.clipped) continue; const aw = ma.away, bw = mb.away; if ((aw && !aw.contains(b)) || (bw && !bw.contains(a))) continue; const fa = ma.fixed, fb = mb.fixed; if (fa !== fb && (stuck(fa) || stuck(fb))) continue; if (fa !== fb && (!fa || !fb || !(fa.contains(fb) || fb.contains(fa)))) { if (!!fa !== !!fb) continue; }
    if (ma.seg && ma.seg === mb.seg) continue; if (ma.row && mb.row) continue;
    const A = ma.R, B = mb.R; if ((b.matches(OVERLAY) && inside(A, B)) || (a.matches(OVERLAY) && inside(B, A))) continue; const gx = Math.max(B.left - A.right, A.left - B.right), gy = Math.max(B.top - A.bottom, A.top - B.bottom);
    if (gx < -0.5 && gy < -0.5) { add('overlap', b, `overlaps ${sig(a)} (in ${nca(a, b)})`); continue; }
    if (gy < 0 && gx < NEAR) { if (gx < GAP - 0.01) add('touch', b, `gap ${r1(Math.max(gx, 0))} px beside ${sig(a)} (in ${nca(a, b)})`); }
    else if (gx < 0 && gy < NEAR) { if (gy < GAP - 0.01) add('touch', b, `gap ${r1(Math.max(gy, 0))} px over/under ${sig(a)} (in ${nca(a, b)})`);
      if (ma.line && ma.line === mb.line && !ma.row && !mb.row && a.parentElement === b.parentElement && (a.parentElement === ma.line || a.parentElement.parentElement === ma.line) && !a.parentElement.matches('.chip-row, .chips, [class*=chips], .segmented') && alone(ma) && alone(mb)) { /* (wrapped chips are a flow, not a stack) */ const ds = Math.abs(A.left - B.left), de = Math.abs(A.right - B.right); if (Math.min(ds, de) > 2) add('stagger', b, `stacked under/over ${sig(a)}: start edges ${r1(ds)} px apart, end edges ${r1(de)} px (in ${nca(a, b)})`); } }
    else if (gx >= 0 && gy >= 0 && Math.max(gx, gy) < 4 - 0.01) add('touch', b, `corner gap ${r1(Math.max(gx, gy))} px to ${sig(a)} (in ${nca(a, b)})`);
  }
  // 3 text
  const lines = (n) => { const tops = new Set(); const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) { if (!x.textContent.trim()) continue; const r = document.createRange(); r.selectNodeContents(x); for (const q of r.getClientRects()) if (q.width > 1) tops.add(Math.round(q.top / 6)); } return tops.size; };
  const clips = (n) => [n, ...n.querySelectorAll('*')].some((x) => /(hidden|clip)/.test(cs(x).overflowX));
  for (const { e, t } of live) {
    const s = cs(t); if (e.tagName === 'INPUT' || e.tagName === 'SELECT' || e.tagName === 'TEXTAREA') continue; const label = (t.textContent || '').trim(); if (!label) continue;
    if (/(hidden|clip)/.test(s.overflowX) && t.scrollWidth > t.clientWidth + 1 && s.textOverflow !== 'ellipsis') add('text', t, `clipped ${t.scrollWidth}>${t.clientWidth}`);
    const r = t.getBoundingClientRect(); const rg = document.createRange(); rg.selectNodeContents(t); const tr = rg.getBoundingClientRect(); if (tr.width > 0 && (tr.right > r.right + 1.5 || tr.left < r.left - 1.5) && !/(auto|scroll)/.test(s.overflowX) && !clips(t)) add('text', t, `overflows ${Math.round(Math.max(tr.right - r.right, r.left - tr.left))} px`);
    if (/(^|\s)(btn|chip|pick-btn)(\s|$)/.test(t.className) || t.matches('[role=tab]')) { if (!t.querySelector('img, picture, video, canvas') && !t.querySelector('p, div, ul') && lines(t) > 1 && !/-webkit-box/.test(s.display)) add('text', t, `label wrapped on ${lines(t)} lines`); }
  }
  // (The menu's names: an ellipsis or a clamp that cuts one is a finding — the reader cannot tell the places apart.)
  for (const e of all) { if (!e.closest('.bottom-nav, .nav-rail, .nav-menu') || e.children.length || !(e.textContent || '').trim()) continue; const s = cs(e); if (e.scrollWidth > e.clientWidth + 1 && (s.textOverflow === 'ellipsis' || /(hidden|clip)/.test(s.overflowX))) add('text', e, `menu name cut ${e.scrollWidth}>${e.clientWidth}`); else if (/-webkit-box/.test(s.display) && e.scrollHeight > e.clientHeight + 1) add('text', e, `menu name cut ${e.scrollHeight}>${e.clientHeight} (lines)`); }
  for (const e of all) { if (e.children.length || !(e.textContent || '').trim()) continue; const s = cs(e); if (s.clipPath !== 'none' && e.clientWidth <= 1) continue; /* (a heading kept for screen readers only) */ if (/(hidden|clip)/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 2 && s.textOverflow !== 'ellipsis' && !e.closest('svg, .marquee') && !/-webkit-box/.test(s.display)) add('text', e, `text clipped ${e.scrollWidth}>${e.clientWidth}`); }
  // 4 groups
  const byParent = new Map(); for (const { t } of live) if (t.parentElement && /(^|\s)btn(\s|$)/.test(t.className) && (t.textContent || '').trim()) (byParent.get(t.parentElement) || byParent.set(t.parentElement, []).get(t.parentElement)).push(t);
  for (const [p, bs] of byParent) { if (bs.length < 2 || p.closest(SEG) || p.matches('.chips, .chip-row')) continue; if ([...p.children].some((c) => c.matches('input, select'))) continue; const rs = bs.map((b) => b.getBoundingClientRect()); if (!rs.every((r) => Math.abs(r.top - rs[0].top) < 8)) continue; if (bs.some((b) => /(^|\s)text(\s|$)/.test(b.className)) && !bs.every((b) => /(^|\s)text(\s|$)/.test(b.className))) continue; const w = rs.map((r) => Math.round(r.width)); if (Math.max(...w) - Math.min(...w) > 3) add('group', p, w.join('/')); }
  // 5 native
  for (const e of all) { const tg = e.tagName; const s = cs(e);
    if (tg === 'PROGRESS' || tg === 'METER') add('native', e, tg.toLowerCase());
    if (tg === 'INPUT' && e.type === 'checkbox' && s.appearance !== 'none' && s.webkitAppearance !== 'none') add('native', e, 'checkbox (a switch is the pattern)');
    if (tg === 'INPUT' && e.type === 'number' && s.appearance !== 'textfield' && s.webkitAppearance !== 'textfield') add('native', e, 'number spinner arrows');
  }
  // 6 colour
  const hueBad = (str) => { const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)(?:[ ,/]+([\d.]+))?/.exec(str || ''); if (!m) return false; if (m[4] !== undefined && +m[4] < 0.3) return false; const r = +m[1] / 255, g = +m[2] / 255, b = +m[3] / 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; if (!d) return false; let h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; const l = (mx + mn) / 2; const sat = d / (1 - Math.abs(2 * l - 1)); return h >= 25 && h <= 65 && sat > 0.4 && l > 0.12 && l < 0.92; };
  const warm = new Set();
  for (const e of document.body.querySelectorAll('*')) { if (e.closest('svg') && e.tagName !== 'svg' && !/^(path|circle|rect|g|line|polygon|polyline|ellipse)$/i.test(e.tagName)) continue; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue; const s = cs(e); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) continue;
    const props = [['color', s.color], ['background', s.backgroundColor], ['borderTop', +parseFloat(s.borderTopWidth) > 0 ? s.borderTopColor : ''], ['borderBottom', +parseFloat(s.borderBottomWidth) > 0 ? s.borderBottomColor : ''], ['borderLeft', +parseFloat(s.borderLeftWidth) > 0 ? s.borderLeftColor : ''], ['outline', s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0 ? s.outlineColor : ''], ['fill', e.closest('svg') ? s.fill : ''], ['stroke', e.closest('svg') ? s.stroke : '']];
    if (e.children.length && !(e.textContent || '').trim()) props[0][1] = ''; if (!e.closest('svg') && !((e.childNodes && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())))) props[0][1] = '';
    for (const [k, v] of props) if (v && hueBad(v)) { const key = sig(e) + k; if (!warm.has(key)) { warm.add(key); add('colour', e, `${k} ${v}`); } }
    if (s.boxShadow && s.boxShadow !== 'none') for (const m of s.boxShadow.matchAll(/rgba?\([^)]*\)/g)) if (hueBad(m[0])) { const key = sig(e) + 'shadow'; if (!warm.has(key)) { warm.add(key); add('colour', e, `shadow ${m[0]}`); } }
  }
  // 7 rtl
  if (rtl) for (const e of all) { if (!(e.childNodes && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()))) continue; const s = cs(e); if ((s.textAlign === 'left' || s.textAlign === 'right') && s.direction === 'rtl' && /[؀-ۿ]/.test(e.textContent) && !e.closest('svg, code, pre, bdi, [dir=ltr]')) add('rtl', e, `text-align ${s.textAlign} pinned`); }
  // 9 crash   the view did not open: the crash screen is never an audited view (a walk of nothing finds nothing)
  for (const e of document.querySelectorAll('.crash-detail')) if (shown(e)) add('crash', e, (e.textContent || '').split('\n')[0].slice(0, 120));
  // 8 loading
  const SPIN = '.spinner, .mini-spinner, .kc-skel, .dc-ph, .skeleton, .loading, .busy, [aria-busy="true"], progress:not([value]), [role=progressbar]:not([aria-valuenow])';
  for (const e of document.body.querySelectorAll(SPIN)) { if (!shown(e) && !e.matches('[aria-busy="true"]')) continue; if (e.getBoundingClientRect().top > innerHeight + 650) continue; /* (a lazy row far below the fold waits, by design, until it is scrolled near — not a stuck loader) */ if (e.matches('[aria-busy="true"]') && !shown(e)) continue; if (e.matches('.busy') && e.closest('button, .chip') && cfg.allowBusyChip) continue; add('loading', e, 'still loading'); }
  // positions for the mirror check
  const rowsOf = new Map(); const rects = live.filter(({ t }) => !hScroll(t)).map(({ t }) => ({ t, r: t.getBoundingClientRect() }));
  for (const x of rects) { const k = Math.round(x.r.top / 8); (rowsOf.get(k) || rowsOf.set(k, []).get(k)).push(x); }
  const pos = rects.map(({ t, r }) => ({ s: sig(t).replace(/ «.*$/, ''), cx: (r.left + r.width / 2) / vw, w: r.width / vw, rn: rowsOf.get(Math.round(r.top / 8)).length }));
  return { out, pos };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// views whose buttons are clicked one by one by --dead (a click must change the state, the route, open a sheet or toast)
const DEAD_VIEWS = ['downloads', 'downloads-add', 'search', 'addons', 'tv-discover', 'tv-browse', 'anime-discover', 'anime-search', 'subs', 'capture', 'videos', 'settings-general', 'settings'];
const DEAD_SKIP = /delete|remove|clear|reset|forget|erase|wipe|restore|uninstall|quit|exit|sign out|log out|حذف|إزالة|مسح|نسيان|إعادة ضبط|استعادة/i;
const STATE = () => { const q = (s) => document.querySelectorAll(s).length; return [location.hash, document.body.innerHTML.length, q('[aria-pressed="true"]'), q('[aria-expanded="true"]'), q('.on'), q('.sheet, [role=dialog], .menu, .popover'), q('.toast, .snackbar, [role=status]:not(.kc-grid-skel):not(.kc-rows)'), document.activeElement && document.activeElement.tagName, document.querySelectorAll('input:checked').length].join('|'); };
async function deadPass(p, name, hash, record) {
  const labels = await p.evaluate((skipSrc) => { const skip = new RegExp(skipSrc, 'i'); const out = []; const shownEl = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }; document.querySelectorAll('button:not([disabled]):not([aria-disabled=true])').forEach((e, i) => { if (!shownEl(e) || e.closest('.nav-rail, .bottom-nav, .rail, .scrim, .sheet') || e.type === 'file') return; const l = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (skip.test(l) || /^(download|add|save|ok)/i.test(l) && false) return; e.dataset.swIdx = String(i); out.push({ i, l }); }); return out.slice(0, 14); }, DEAD_SKIP.source);
  for (const { i, l } of labels) {
    // (A click that opens the system's file chooser changes nothing in the page: the chooser itself is the change.)
    let chose = false; const onChooser = (fc) => { chose = true; void fc.setFiles([]).catch(() => undefined); }; p.on('filechooser', onChooser);
    const before = await p.evaluate(STATE); const ok = await p.evaluate((i) => { const e = document.querySelector(`[data-sw-idx="${i}"]`); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, i); if (!ok) continue; await wait(450);
    const after = await p.evaluate(STATE); const same = before === after && !chose; p.off('filechooser', onChooser);
    if (same) record({ rule: 'dead', ctl: `button «${l}»`, info: 'a click changed nothing (no state, route, sheet or toast)' });
    await p.keyboard.press('Escape'); await wait(150); await p.evaluate(() => document.querySelectorAll('.scrim, .sheet-scrim').forEach((x) => x.click())); await wait(150);
    if ((await p.evaluate(() => location.hash)) !== hash) { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1200); }
  }
}
async function open(br, pl, lang, theme) {
  const P = PLATS[pl]; const ctx = await br.newContext(P.pc ? { viewport: { width: P.w, height: P.h } } : { viewport: { width: P.w, height: P.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await F.routes(ctx, { meta: (i) => ({ videos: [1, 2, 3].map((n) => ({ id: `tt3000001:1:${n}`, season: 1, episode: n, name: `Episode ${n}`, released: '2024-01-0' + n + 'T00:00:00Z' })) }) });
  await F.anilist(ctx);
  // (The 🔗 «Add from a link» sheet: a made-up post — two pictures, a quoted one, two replies — mapped by the resolvers' hook.)
  const pic = (c) => ({ fullsize: `https://img.example/solid/${c}.png`, thumb: `https://img.example/solid/${c}.png`, aspectRatio: { width: 1200, height: 800 } });
  const post = (did, handle, id, text, cs) => ({ uri: `at://${did}/app.bsky.feed.post/${id}`, author: { did, handle }, record: { text, createdAt: '2026-01-01T00:00:00Z' }, embed: { $type: 'app.bsky.embed.images#view', images: cs.map(pic) } });
  const thread = { thread: { post: { ...post('did:a', 'mira.walk.test', 'p1', 'Harbour lights at dusk', []), embed: { $type: 'app.bsky.embed.recordWithMedia#view', media: { $type: 'app.bsky.embed.images#view', images: [pic('70-110-190'), pic('60-160-120')] }, record: { record: { uri: 'at://did:q/app.bsky.feed.post/q1', author: { handle: 'quoted.walk.test', did: 'did:q' }, value: { text: 'the first photo' }, embeds: [{ $type: 'app.bsky.embed.images#view', images: [pic('120-120-130')] }] } } } }, replies: [{ post: post('did:b', 'reply.walk.test', 'r1', 'lovely', ['150-90-170']), replies: [{ post: post('did:c', 'reply2.walk.test', 'r2', 'same', ['90-150-160']), replies: [] }] }] } };
  await ctx.route('https://api.sky.walk.test/**', (r) => r.fulfill({ headers: F.cors, contentType: 'application/json', body: JSON.stringify(thread) }));
  await ctx.addInitScript(() => { window.__ktLinkTest = { hosts: { 'sky.walk.test': 'sky' }, api: { sky: 'https://api.sky.walk.test' } }; });
  await ctx.route('https://graphql.anilist.co/**', (r) => { if (r.request().method() === 'OPTIONS') return r.fulfill({ headers: F.cors, body: '' }); const q = JSON.parse(r.request().postData() || '{}').query || ''; if (/\bMedia\s*\(/.test(q) && !q.includes('trending:')) return r.fulfill({ headers: F.cors, json: { data: { Media: { id: 101, idMal: null, title: { romaji: 'Glass Harbour', english: 'Glass Harbour', native: null, userPreferred: 'Glass Harbour' }, coverImage: { large: 'https://img.example/poster/1.png', extraLarge: 'https://img.example/poster/1.png', color: '#446688' }, bannerImage: 'https://img.example/bg/1.png', format: 'TV', status: 'RELEASING', episodes: 12, season: 'FALL', seasonYear: 2026, startDate: { year: 2026 }, genres: ['Action', 'Drama'], averageScore: 78, popularity: 1000, isAdult: false, description: 'A made-up show.', duration: 24, studios: { nodes: [{ id: 7, name: 'Studio Seven' }] }, nextAiringEpisode: { airingAt: Math.floor(Date.now() / 1000) + 86400, episode: 3 }, mediaListEntry: null, relations: { edges: [] }, characters: { edges: [] }, staff: { edges: [] }, recommendations: { nodes: [] }, trailer: null, tags: [], externalLinks: [], streamingEpisodes: [] } } } }); return r.fallback(); });
  const tasks = (() => { const now = Date.now(); const mk = (id, name, state, extra = {}) => ({ id, kind: 'http', name, source: { url: `https://files.example/${id}` }, dir: '/downloads', state, done: 0, total: 0, downSpeed: 0, upSpeed: 0, files: [], addedAt: now - 60e3, engine: 'native', ...extra }); return [mk('a', 'glass-harbour-s01e01.mkv', 'downloading', { done: 4e8, total: 1e9, downSpeed: 2.5e6 }), mk('b', 'orbit.mp4', 'paused', { done: 1e8, total: 5e8, paused: true }), mk('c', 'a-very-long-file-name-that-keeps-going-and-going-for-a-while-longer-than-a-line.mkv', 'done', { done: 7e8, total: 7e8, doneAt: now }), mk('d', 'broken.zip', 'error', { error: 'connection reset' })]; })();
  await ctx.addInitScript(({ lang, theme, pc, tasks, menu }) => {
    if (!sessionStorage.getItem('sw-init')) { sessionStorage.setItem('sw-init', '1'); localStorage.setItem('kr.lang', lang); localStorage.setItem('kt.settings', JSON.stringify({ addons: ['anime', 'tv', 'player', 'files', 'video', 'subtitles'], lang, uiMode: theme, navOrder: ['downloads'], menuStyle: menu === 'rail' ? 'rail' : undefined })); localStorage.setItem('kt.update.lastCheck', String(Date.now())); localStorage.setItem('kt.pc.starter', '1'); localStorage.setItem('kt.tv.tab', 'discover'); localStorage.setItem('kt.anime.tab', 'discover'); localStorage.setItem('kt.firstrun', '1'); }
    const subs = new Set(); const api = { list: async () => (pc ? tasks.map((x) => ({ ...x })) : { tasks: tasks.map((x) => ({ ...x })) }), defaultDir: async () => (pc ? '/home/walk/Downloads' : { dir: '/storage/emulated/0/Download/Kurokawa' }), pickDir: async () => (pc ? '/home/walk/Other' : { dir: '/x' }), freeSpace: async () => 5e11 };
    // (A listener of the stub shell — onBattery, onX… — hands back its «stop» at once, as the real shell does: an async stub
    // made the Battery view's dispose throw, and every Settings view walked after it was the crash screen, audited empty.)
    if (pc) { const bridge = { platform: 'desktop', available: true, os: 'linux', ...api, onTasks: (cb) => { subs.add(cb); cb(tasks.map((x) => ({ ...x }))); return () => subs.delete(cb); }, on: () => () => {} }; window.kurokawaTools = new Proxy(bridge, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : /^on[A-Z]/.test(String(k)) ? () => () => {} : async () => undefined) }); }
    else { api.addListener = async () => ({ remove() {} }); const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'httpRequest' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
  }, { lang, theme, pc: P.pc, tasks, menu: MENU });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000); p.errs = []; p.on('pageerror', (e) => p.errs.push(e.message + ' @ ' + String(e.stack).split('\n').slice(1,3).join(' ').replace(/https?:[^ ]*\//g,'')));
  return { ctx, p };
}

(async () => {
  if (argv.includes('--list')) { console.log(VIEWS.map((v) => v[0]).join(' ')); return; }
  const web = F.serve(); const base = `http://127.0.0.1:${web.address().port}/`; const br = await chromium.launch(); const found = new Map(); let views = 0;
  const record = (pl, lang, theme, view, f) => {
    const ex = EXEMPT.find(([r, v, c, , plat]) => r === f.rule && view.startsWith(v) && f.ctl.startsWith(c) && (!plat || plat.test(pl))); if (ex) return;
    const key = `${pl} ${lang} ${view} | ${f.ctl} | ${f.rule}`; const e = found.get(key) || { pl, lang, view, ctl: f.ctl, rule: f.rule, info: new Set(), themes: new Set() }; e.info.add(f.info); e.themes.add(theme); found.set(key, e);
  };
  for (const pl of PL) for (const theme of THEMES) for (const lang of LANGS) {
    const P = PLATS[pl]; const { ctx, p } = await open(br, pl, lang, theme); await p.goto(base + '#/'); await p.waitForSelector('.view', { timeout: 15000 }); await wait(500);
    const snapFile = path.join(SNAP, `kt-sizewalk-${pl}-${theme}${P.pc && MENU === 'rail' ? '-rail' : ''}${PART ? '-' + PART : ''}-en.json`); const snap = lang === 'en' ? {} : (fs.existsSync(snapFile) ? JSON.parse(fs.readFileSync(snapFile, 'utf8')) : null); const mine = {};
    const cfg = { min: P.min, rtl: lang === 'ar', dom: argv.includes('--dom') };
    const runView = async (name) => {
      views++; const res = await p.evaluate(audit, cfg); if (argv.includes('--pos')) console.log('POS', lang, name, JSON.stringify(res.pos.filter((c) => /chip/.test(c.s)).map((c) => [c.s.slice(7), Math.round(c.cx * 100)]))); for (const f of res.out) record(pl, lang, theme, name, f); mine[name] = res.pos;
      if (lang === 'ar' && snap && snap[name]) { const en = snap[name]; const cnt = {}; for (const c of res.pos) { const k = c.s; cnt[k] = (cnt[k] || 0) + 1; const mates = en.filter((x) => x.s === k); const m = mates[cnt[k] - 1]; if (m && mates.length === res.pos.filter((x) => x.s === k).length && m.rn === c.rn && Math.abs(m.cx - 0.5) > 0.14 && Math.abs(c.cx - 0.5) > 0.14 && Math.sign(m.cx - 0.5) === Math.sign(c.cx - 0.5) && m.w < 0.5) record(pl, lang, theme, name, { rule: 'rtl', ctl: k, info: `not mirrored: at ${Math.round(m.cx * 100)}% in English, ${Math.round(c.cx * 100)}% in Arabic` }); } }
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `sw-${name}-${pl}-${lang}-${theme}.png`) }).catch(() => undefined);
    };
    for (const [name, hash, prep] of VIEWS) {
      if (ONLY && !name.startsWith(ONLY)) continue; if (PART && (PART === 'settings') !== name.startsWith('settings-')) continue;
      try {
        await p.evaluate((h) => { location.hash = h; }, hash); await wait(2300);
        if (name.startsWith('settings-') && P.pc) await p.evaluate(() => document.querySelectorAll('.settings-view .card.folded, .settings-view .card:not(.open)').forEach((c) => c.querySelector('.card-title, h3')?.click())); await wait(150);
        if (prep) { await p.evaluate(prep); await wait(name.includes('>') ? 1100 : 500); }
        await runView(name);
        // sheets and menus this view opens with its own buttons
        let used = 0; if (!name.includes('>')) for (const [sel, tname] of TRIGGERS) { if (used >= 3 || /^settings-/.test(name) && used >= 1) break; const n = await p.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.disabled && !e.closest('.nav-rail, .bottom-nav, .rail'); }).length, sel); if (!n) continue;
          const before = await p.evaluate(() => location.hash); await p.evaluate((s) => { const e = [...document.querySelectorAll(s)].find((x) => { const r = x.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !x.disabled && !x.closest('.nav-rail, .bottom-nav, .rail'); }); e.click(); }, sel); await wait(700);
          const opened = await p.evaluate(() => !!document.querySelector('.sheet, .menu, .dialog, .popover, [role=dialog], [role=menu], .sheet-scrim, .scrim'));
          if (opened) { used++; await runView(`${name}>${tname}`); await p.keyboard.press('Escape'); await wait(300); await p.evaluate(() => document.querySelectorAll('.scrim, .sheet-scrim').forEach((x) => x.click())); await wait(300); }
          if ((await p.evaluate(() => location.hash)) !== before) { await p.evaluate((h) => { location.hash = h; }, hash); await wait(900); } }
        if (DEAD && DEAD_VIEWS.includes(name) && theme === 'dark') { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1500); await deadPass(p, name, hash, (f) => record(pl, lang, theme, name, f)); }
      } catch (e) { console.log(`ERR   ${pl} ${lang} ${theme} ${name}: ${String(e.message).split('\n')[0]}`); }
    }
    if (p.errs.length) console.log(`page errors ${pl} ${lang} ${theme}: ${[...new Set(p.errs)].slice(0, 3).join(' || ')}`);
    if (lang === 'en') fs.writeFileSync(snapFile, JSON.stringify(mine)); else if (!snap) console.log(`note: no English snapshot for ${pl} ${theme}: the mirror check was skipped (run en first)`);
    await ctx.close();
  }
  // ---- the list: one line per kind of fault (rule, the control's class), with how many and where
  const rows = [...found.values()]; const groups = new Map();
  for (const r of rows) { const cls = r.ctl.replace(/ «.*$/, ''); const k = `${r.pl}|${r.rule}|${cls}|${[...r.info].map((i) => i.replace(/[0-9.]+/g, '#')).slice(0, 1)[0]}`; const g = groups.get(k) || { r, n: 0, views: new Set(), langs: new Set(), themes: new Set(), ex: [] }; g.n++; g.views.add(r.view); g.langs.add(r.lang); r.themes.forEach((x) => g.themes.add(x)); if (g.ex.length < 2) g.ex.push(`${r.ctl.replace(/^[^«]*/, '')} ${[...r.info][0]}`); groups.set(k, g); }
  const sorted = [...groups.values()].sort((a, b) => a.r.pl.localeCompare(b.r.pl) || a.r.rule.localeCompare(b.r.rule) || b.n - a.n);
  for (const g of sorted) console.log(`FINDING ${g.r.pl} ${[...g.langs].join('/')} ${[...g.themes].join('/')} ${g.r.rule} | ${g.r.ctl.replace(/ «.*$/, '')} | x${g.n} in ${[...g.views].slice(0, 4).join(', ')}${g.views.size > 4 ? ' …' : ''} | ${g.ex.join(' ; ')}`);
  if (flag('--full')) fs.writeFileSync(flag('--full'), rows.map((r) => `${r.pl} ${r.lang} [${[...r.themes].join('/')}] ${r.view} | ${r.ctl} | ${r.rule} | ${[...r.info].join(' ; ')}`).join('\n'));
  const sum = {}; for (const r of rows) { sum[r.pl] = sum[r.pl] || {}; sum[r.pl][r.rule] = (sum[r.pl][r.rule] || 0) + 1; }
  console.log(`${views} views audited; ${rows.length} findings (${groups.size} kinds) ${JSON.stringify(sum)}`);
  await br.close(); web.close(); process.exit(rows.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
