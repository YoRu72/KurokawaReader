// node tests/sizewalk.cjs <pc|p360|p412|all> [en|ar] [--theme dark|light] [--menu panel|rail] [--part views|settings] [--only <view>] [--dead] [--list] [--shots <dir>]
// The UI audit walker: opens EVERY view of the app (and the sheets / menus a view opens with its own buttons) with made-up
// fixture data (nothing real is reached: the catalogue, AniList and the pictures are answered here, everything else is
// refused), at a computer 1280x800 (mouse and keys), a phone 360x800 and a phone 412x915, in English and Arabic, dark and
// light, and checks every visible interactive control for
//   1 size      target at least 40 px (computer) / 48 px (phone) each way (a hit area drawn by ::before/::after counts);
//   2 touch     no two controls side by side or stacked closer than 8 px (border boxes, a kissing pill counts), a corner
//               to corner pair 4 px; «overlap» two boxes that cross; «stagger» two controls stacked in one row that share
//               neither edge (> 2 px); controls made to join are declared (.segmented, tabs, .kt-join) and skipped;
//   3 text      no text clipped or overflowing its control, no label on more than two lines (UIHUNT2), no name of the menu (bottom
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
// (UIHUNT2: p320 and a phone turned (780x360) for --hunt; «all» stays the three of the release chain. A list: p320,land.)
PLATS.p320 = { w: 320, h: 720, pc: false, min: 48 }; PLATS.land = { w: 780, h: 360, pc: false, min: 48 };
const platArg = argv.find((a) => a.split(',').every((x) => PLATS[x]) || a === 'all') || 'all'; const PL = platArg === 'all' ? ['pc', 'p360', 'p412'] : platArg.split(',');
const LANGS = argv.includes('en') ? ['en'] : argv.includes('ar') ? ['ar'] : ['en', 'ar']; const THEMES = flag('--theme') ? [flag('--theme')] : ['dark', 'light'];
// --hunt: the UIHUNT2 kinds too (tests/uiaudit.cjs: overflow-label, off-screen, slider-fill, stacked-sheets, stray-text,
// truncated-title, scroll-cut, contrast, tiny-text, unequal-row, missing-label, empty-icon, rtl-mirror, safe-area,
// dead-area); --long: the long-string pseudo-locale (every label 40 % longer; tests only).
// --slice k/n: every n-th view from the k-th (0-based), so a hunt entry of the release chain stays inside the runner's time.
const SLICE = /^(\d+)\/(\d+)$/.test(flag('--slice') || '') ? flag('--slice').split('/').map(Number) : null;
const HUNT = argv.includes('--hunt'); const LONG = argv.includes('--long'); const UA = HUNT || LONG ? require('./uiaudit.cjs') : null;
const MENU = flag('--menu') === 'rail' ? 'rail' : 'panel'; const ONLY = flag('--only'); const PART = flag('--part'); const DEAD = argv.includes('--dead'); const SHOTS = flag('--shots'); const SNAP = os.tmpdir();
setTimeout(() => { console.log('FAIL timed out'); process.exit(1); }, 1500000).unref();

// rule|view-prefix|control-prefix -> reason [, the platforms it holds for]. Keep this list short and honest.
const EXEMPT = [
  ['size', '', 'a.inline', 'an inline text link inside a sentence (WCAG 2.5.8 allows it)'],
  ['size', '', 'button.dc-dot', 'the phone\'s classic hero (P03 restored it as it was): its dots mark a swiped carousel, 14 px apart — a full-size target each needs the phone redesign the owner previews first (P05); the computer\'s dots are full-size (styles/pclayout.css) and still checked', /^(p\d|land)/],
  ['dead', 'subs', 'button «Subtitle workshop»', 'asks the shell\'s own file picker for a subtitle first (the fixture\'s shell is a stub that picks nothing); tests/subs.cjs covers the workshop'],
  ['dead', 'videos', 'button «Open a video file»', 'asks the shell\'s own file picker for a video (the fixture\'s shell is a stub that picks nothing); tests/novideo.cjs covers the path it opens'],
  ['dead', '', 'button «Open the browser»', 'opens the app\'s browser window outside the page: the fixture\'s shell is a stub, so nothing here changes (tests/browsewalk.cjs covers it)'],
  ['loading', 'files', 'div.spinner', 'the fixture has no storage to list: the page waits for the host and shows its own «still reading» card with Try again after 8 s (tests/filesstable.cjs); not a stuck page'],
  ['rtl', 'anime-entry', 'button.btn.text.small', 'the «Sign in» text button inside a wrapping sentence: the Arabic sentence breaks at another word, so the button ends its second line where the English one began it (a width effect, not hard-coded left/right)'],
  ['rtl', 'anime-search', 'button.btn.tonal.small', 'a wrapping row: the longer Arabic label moves the filter button to the next line, where it still starts at the right edge (a width effect, not hard-coded left/right)'],
];

const PLAYER_SUBS = ['playback', 'skipping', 'decoding', 'sound', 'subtitles', 'while'];
// (Every card of Settings, as the page lists them — GAP1 found ten never walked: AniList, Sync, Streaming, Library,
// Appearance, Notifications, Battery, aria2, Anime, TV.)
const SETTINGS = ['general', 'anilist', 'sync', 'episodes', 'streaming', 'library', 'appearance', 'notifications', 'downloads', 'connection', 'sounds', 'player', 'battery', 'sublangs', 'video', 'models', 'antivirus', 'privacy', 'aria2', 'addons', 'anime', 'animeinfo', 'tv', 'storage', 'backup', 'apps', 'updates', 'about'];
const VIEWS = [
  // (The Add sheet is asked for over the page in front: walked right after the downloads, so it stands over them.)
  ['downloads', '#/'], ['downloads-add', '#/add'], ['downloads-task', '#/task/a'], ['search', '#/search?q=glass'], ['addons', '#/addons'],
  ['anime-discover', '#/anime?tab=discover'], ['anime-search', '#/anime?tab=search'], ['anime-schedule', '#/anime?tab=schedule'], ['anime-season', '#/anime?tab=season'], ['anime-entry', '#/anime/101'], ['anime-studio', '#/anime/studio/7?name=Studio%20Seven'],
  ['subs', '#/subs'], ['subs-q', '#/subs?q=glass'],
  ['tv-discover', '#/tv?tab=discover'], ['tv-browse', '#/tv?tab=browse'], ['tv-schedule', '#/tv?tab=schedule'], ['tv-search', '#/tv?tab=search&q=glass'], ['tv-watchlist', '#/tv?tab=watchlist'], ['tv-title', '#/tv/series/tt3000001'], ['tv-movie', '#/tv/movie/tt3100007'],
  // (The phone's ways between places: the search of the whole app, a place held in the bar, the bar's arrangement.)
  ['find', '#/find'], ['find-words', '#/find?q=an'], ['nav>held', '#/', `document.querySelector('.bottom-nav [data-dest="anime"]')?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))`],
  ['nav>bar', '#/', `(async () => { document.querySelector('.nav-more')?.click(); await new Promise((r) => setTimeout(r, 600)); document.querySelector('.nav-menu-edit')?.click(); })()`],
  ['videos', '#/videos'], ['files', '#/files'], ['screen', '#/screen'], ['capture', '#/capture'], ['capture-link', '#/capture?link=' + encodeURIComponent('https://sky.walk.test/profile/mira.walk.test/post/p1')], ['battery', '#/battery'], ['courses', '#/courses'],
  // (Every section of Settings, one page at a time on a phone too, and the Player section's sub-groups each a page of
  // its own: #/settings/player/<sub>.)
  ...SETTINGS.map((s) => ['settings-' + s, '#/settings/' + s]),
  // (Sheets that Settings opens from its rows, audited open: the profiles, a new profile, the collections, the speed test.)
  ['settings-library>profiles', '#/settings/library', `document.querySelector('.prof-manage-btn')?.click()`],
  ['settings-library>profile-new', '#/settings/library', `(async () => { document.querySelector('.prof-manage-btn')?.click(); await new Promise((r) => setTimeout(r, 600)); document.querySelector('.sheet .prof-add')?.click(); })()`],
  ['settings-library>collections', '#/settings/library', `document.querySelector('.col-manage-btn')?.click()`],
  ['settings-downloads>speedtest', '#/settings/downloads', `document.querySelector('.speed-btn')?.click()`],
  ...PLAYER_SUBS.map((g) => ['settings-player-' + g, '#/settings/player/' + g]),
];
// buttons that open a sheet / menu / dialog of the view: clicked in turn, the sheet audited as its own view
const TRIGGERS = [['.fab, .rail-fab', 'fab'], ['.pick-btn', 'picker'], ['button[aria-haspopup]', 'menu'], ['.topbar .icon-btn:not([data-icon="back"])', 'topbar-button'], ['.dc-hero-btn, .more-btn', 'hero-button']];

/** Runs in the page: returns [{ rule, ctl, info }]. */
function audit(cfg) {
  const out = []; const min = cfg.min; const vw = document.documentElement.clientWidth; const rtl = cfg.rtl;
  const add = (rule, e, info) => out.push({ rule, ctl: sig(e), info: (info || '') + (cfg.dom ? ' DOM ' + (e.parentElement || e).outerHTML.replace(/\s+/g, ' ').slice(0, 260) : '') });
  const sig = (e) => { let s = e.tagName.toLowerCase(); const c = [...e.classList].slice(0, 3).join('.'); if (c) s += '.' + c; if (e.id) s += '#' + e.id; const tx = ((e.getAttribute && (e.getAttribute('aria-label') || e.getAttribute('title'))) || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40); return s + (tx ? ` «${tx}»` : ''); };
  const cs = (e, p) => getComputedStyle(e, p);
  // (Clipped away whole — the arrows a list shows only to the keyboard and a screen reader —: nothing to see or to touch.)
  const shown = (e) => { const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let a = e; a && a !== document.documentElement; a = a.parentElement) { const s = cs(a); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0 || s.clipPath === 'inset(50%)' || a.hidden || a.inert) return false; if (a.parentElement && a.parentElement.tagName === 'DETAILS' && !a.parentElement.open && a.tagName !== 'SUMMARY') return false; } return true; };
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
  for (const { e, t } of live) { if (inlineLink(e) || e.matches('input[type=range]') && false) continue; const r = t.getBoundingClientRect(); const hb = hit(t); const w = Math.max(r.width, hb.w), h = Math.max(r.height, hb.h); const tgt = e.matches('input[type=range]') ? { w, h: Math.max(h, 0) } : { w, h }; /* (The line between two panes is dragged along its length: 12 px across it are enough for a mouse.) */ if (e.matches('[role=separator]') && e.closest('html.pc') && Math.min(tgt.w, tgt.h) >= 11.5 && Math.max(tgt.w, tgt.h) >= min) continue; if (tgt.w < min - 0.5 || tgt.h < min - 0.5) add('size', t, `${Math.round(tgt.w)}x${Math.round(tgt.h)} < ${min}`); }
  // 2 touch / overlap / stagger — every pair of controls side by side or stacked (border boxes within 24 px in one axis and
  // overlapping in the other) keeps at least 8 px between them: a rounded pill that kisses its neighbour touches. A corner
  // to corner pair keeps 4 px. Two boxes that cross are an «overlap». Controls stacked in one row (.row, .switch-row,
  // .field) share their start or their end edge: more than 2 px off is a «stagger». Made to join, so skipped: the controls
  // of one declared group (SEG — a segmented control, tabs, the menu — or an explicit .kt-join, e.g. an input with its
  // attached button; on a phone a page's second choices, «Week | Month» and «All | Yours», one pill each), and two rows of
  // one list (ROWLIKE: a whole row is the target, a divider parts them).
  const SEG = '.seg, .segmented, [role=tablist], .bottom-nav, .nav-rail, .pill-nav, .tabs, .kt-join, html:not(.pc) .sched-bar > .rc-views, html:not(.pc) .joined';
  const ROWLIKE = 'label.row, label.switch-row, .switch-row, button.row, [role=menuitem], [role=menuitemradio], [role=option], .list-row, .fx-card > .fx-row > .fx-row-main:only-child';
  // (A phone's Settings: a choice is its whole row — its button lies over the row, edge on edge —, and About's ways out
  // are rows from side to side. Only a button that fills its row is one: a smaller one in it keeps the 8 px.)
  const wholeRow = (t) => { const pick = t.matches('.pick-btn'); const p = pick ? t.closest('.row') : t.matches('.about-acts > .btn') ? t.parentElement : null; if (!p) return false; const a = t.getBoundingClientRect(), b = p.getBoundingClientRect(); const eq = (x, y) => Math.abs(x - y) <= 1; return eq(a.left, b.left) && eq(a.right, b.right) && (!pick || (eq(a.top, b.top) && eq(a.bottom, b.bottom))); };
  // (A card that is one big button may carry its own corner actions laid on top of it — a theme card's «Customise» and
  // «Download pictures» —: declared here, such a button inside the box it is laid on is not an overlap.)
  const OVERLAY = '.tg-edit, .tg-act, .cover-edit';
  // (An entry's banner is the backdrop of its head: the row with the cover and the title is laid over its faded lower
  // part (.anime-head-row's negative margin), above it for a touch. Nothing else may cross the banner.)
  const backdrop = (P, Q) => P.matches('.anime-head > img.anime-banner') && !!Q.closest('.anime-head-row') && Q.closest('.anime-head') === P.parentElement;
  const inside = (P, Q) => Q.left >= P.left - 0.5 && Q.right <= P.right + 0.5 && Q.top >= P.top - 0.5 && Q.bottom <= P.bottom + 0.5;
  const GAP = 8, NEAR = 24; const r1 = (x) => Math.round(x * 10) / 10;
  const meta = live.map(({ t }) => ({ t, R: t.getBoundingClientRect(), clipped: edgeClipped(t), away: awayFrom(t), fixed: fixedOf(t), seg: t.closest(SEG), row: t.matches(ROWLIKE) || wholeRow(t), line: t.parentElement && t.parentElement.closest('.row, .switch-row, .field') }));
  // (A stack is one control per line: a control with a neighbour beside it in the same box is part of a flow — a wrapped
  // row of buttons — and its edges are the flow's business, not a stagger.)
  const alone = (m) => !meta.some((o) => o !== m && o.t.parentElement === m.t.parentElement && Math.max(o.R.top - m.R.bottom, m.R.top - o.R.bottom) < 0);
  const nca = (a, b) => { let x = a.parentElement; while (x && !x.contains(b)) x = x.parentElement; return x ? sig(x).replace(/ «.*$/, '') : 'body'; };
  for (let i = 0; i < meta.length; i++) for (let j = i + 1; j < meta.length; j++) {
    const ma = meta[i], mb = meta[j]; const a = ma.t, b = mb.t; if (a.contains(b) || b.contains(a)) continue; if (ma.clipped || mb.clipped) continue; const aw = ma.away, bw = mb.away; if ((aw && !aw.contains(b)) || (bw && !bw.contains(a))) continue; const fa = ma.fixed, fb = mb.fixed; if (fa !== fb && (stuck(fa) || stuck(fb))) continue; if (fa !== fb && (!fa || !fb || !(fa.contains(fb) || fb.contains(fa)))) { if (!!fa !== !!fb) continue; }
    if (ma.seg && ma.seg === mb.seg) continue; if (ma.row && mb.row) continue;
    const A = ma.R, B = mb.R; if (backdrop(a, b) || backdrop(b, a)) continue; if ((b.matches(OVERLAY) && inside(A, B)) || (a.matches(OVERLAY) && inside(B, A))) continue; const gx = Math.max(B.left - A.right, A.left - B.right), gy = Math.max(B.top - A.bottom, A.top - B.bottom);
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
    if (/(^|\s)(btn|chip|pick-btn)(\s|$)/.test(t.className) || t.matches('[role=tab]')) { if (!t.querySelector('img, picture, video, canvas') && !t.querySelector('p, div, ul') && lines(t) > 2 && !/-webkit-box/.test(s.display)) add('text', t, `label wrapped on ${lines(t)} lines`); /* (UIHUNT2: a label its button lets wrap may take two lines — the fallback the owner asked for over a label leaving its pill) */ }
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
  // 10 hunt (UIHUNT2, cfg.hunt; cfg.kinds narrows it) — the classes of fault the gap rules cannot see. tests/uiaudit.cjs
  // runs this same function (with the scrolling, the inset and the slider pixels that need the browser from outside).
  if (cfg.hunt) {
    const K = (k) => !cfg.kinds || cfg.kinds.includes(k); const pcMode = min <= 40; const vh = innerHeight; const R0 = (x) => Math.round(x);
    const inScope = (e) => (!cfg.scope || !!e.closest(cfg.scope)) && (!top || top.contains(e));
    const txt1 = (e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('').trim();
    const colorOf = (c) => { let m = /^rgba?\(([^)]+)\)/.exec(c || ''); if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; } m = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c || ''); if (m) return [+m[1] * 255, +m[2] * 255, +m[3] * 255, m[4] !== undefined ? +m[4] : 1]; m = /^oklab\(([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(c || ''); /* (What the browser says while a colour goes over into one of color-mix: read as nothing, a filled button had no ground.) */ if (m) { const [L, a, b] = [+m[1], +m[2], +m[3]], l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, k = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, q = (L - 0.0894841775 * a - 1.291485548 * b) ** 3; return [...[4.0767416621 * l - 3.3077115913 * k + 0.2309699292 * q, -1.2684380046 * l + 2.6097574011 * k - 0.3413193965 * q, -0.0041960863 * l - 0.7034186147 * k + 1.707614701 * q].map((v) => { const x = Math.min(1, Math.max(0, v)); return 255 * (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055); }), m[4] !== undefined ? +m[4] : 1]; } return null; };
    const alphaOf = (c) => (colorOf(c) || [0, 0, 0, 0])[3];
    const ownText = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && /[\p{L}\p{N}]/u.test(n.textContent));
    // (clipped away: a folded group's content, a slide scrolled out of its box — nothing of it on the screen)
    const away2 = (e) => { const q = e.getBoundingClientRect(); let L = q.left, T = q.top, Rr = q.right, B = q.bottom; for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const b = a.getBoundingClientRect(); L = Math.max(L, b.left); T = Math.max(T, b.top); Rr = Math.min(Rr, b.right); B = Math.min(B, b.bottom); } } return Rr - L < 1 || B - T < 2; };
    const leaves = all.filter((e) => ownText(e) && inScope(e) && !e.closest('svg, script, style, noscript, [aria-hidden="true"], option') && !covered(e) && !away2(e));
    const xScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (/(auto|scroll)/.test(s.overflowX) && a.scrollWidth > a.clientWidth + 1) return a; } return null; };
    const yScroller = (e) => { for (let a = e.parentElement; a && a !== document.body; a = a.parentElement) { const s = cs(a); if (/(auto|scroll)/.test(s.overflowY) && a.scrollHeight > a.clientHeight + 1) return a; } return null; };
    const ellipsised = (x, upTo) => { for (let a = x; a && a !== upTo.parentElement; a = a.parentElement) { const s = cs(a); if (s.textOverflow === 'ellipsis' && /(hidden|clip)/.test(s.overflowX)) return true; if (/-webkit-box/.test(s.display)) return true; } return false; };
    const absIn = (x, upTo) => { for (let a = x; a && a !== upTo; a = a.parentElement) { const p = cs(a).position; if (p === 'absolute' || p === 'fixed') return true; } return false; };
    const textRects = (n) => { const out2 = []; const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT); for (let x = w.nextNode(); x; x = w.nextNode()) { if (!x.textContent.trim() || !shown(x.parentElement)) continue; const r = document.createRange(); r.selectNodeContents(x); for (const q of r.getClientRects()) if (q.width > 0.5) out2.push({ q, el: x.parentElement }); } return out2; };
    // overflow-label: the text or the icon of a button / chip / tab / row outside the control's own border box
    const LABELLED = 'button, .btn, .chip, [role=tab], [role=button], .dest-row, .list-row, .pick-btn, [role=menuitem], [role=option], [role=radio], a.btn';
    if (K('overflow-label')) for (const { t } of live) {
      if (!t.matches(LABELLED) || t.matches('input, select, textarea')) continue; const R = t.getBoundingClientRect(); let worst = 0, what = '';
      const out1 = (q, w) => { const o = Math.max(R.left - q.left, q.right - R.right, R.top - q.top, q.bottom - R.bottom); if (o > worst) { worst = o; what = w; } };
      for (const x of t.querySelectorAll('svg, img')) { if (x.parentElement.closest('svg') || !shown(x) || absIn(x, t)) continue; out1(x.getBoundingClientRect(), 'its icon'); }
      for (const { q, el } of textRects(t)) { if (absIn(el, t) || ellipsised(el, t)) continue; out1(q, `its text «${(el.textContent || '').trim().slice(0, 30)}»`); }
      if (worst > 1) add('overflow-label', t, `${what} ${r1(worst)} px outside the control (${R0(R.width)}x${R0(R.height)})`);
    }
    // off-screen: a control or a text partly outside the screen, or outside its sheet / dialog (not in a scroller that reaches it)
    if (K('off-screen')) { const seen2 = new Set(); for (const e of [...live.map((x) => x.t), ...leaves]) {
      if (seen2.has(e)) continue; seen2.add(e); if (xScroller(e)) continue; const r = e.getBoundingClientRect(); const m = top && top.contains(e) ? top.getBoundingClientRect() : null;
      const L = Math.max(0, m ? m.left : 0), Rr = Math.min(vw, m ? m.right : vw); let o = Math.max(L - r.left, r.right - Rr);
      // (cut by a box that hides its overflow: the text rules' business, or a carousel's slide out of sight)
      let hidden2 = false; for (let a = e.parentElement; a && a !== document.body && a !== top; a = a.parentElement) { const s = cs(a); if (s.overflowX !== 'visible') { const b = a.getBoundingClientRect(); if (r.left >= b.left - 1 && r.right <= b.right + 1) break; hidden2 = true; break; } }
      if (hidden2) continue; let side = o > 1.5 ? 'side' : '';
      if (!side && fixedOf(e) && !yScroller(e)) { const ob = r.bottom - vh; if (ob > 1.5) { o = ob; side = 'bottom'; } }
      if (side) add('off-screen', e, `${r1(o)} px past the ${m ? 'sheet\'s' : 'screen\'s'} ${side} edge`);
    } }
    // stacked-sheets: more than one modal sheet / dialog at once without a declared child (openSheet({ stack }) → .stacked)
    if (K('stacked-sheets')) { const ms = [...document.querySelectorAll('.sheet, [role=dialog][aria-modal=true], .dialog')].filter(shown).filter((m) => !m.parentElement.closest('.sheet, [role=dialog], .dialog')); const roots = ms.filter((m) => !m.classList.contains('stacked') && !m.hasAttribute('data-child-of'));
      if (roots.length > 1) for (const m of roots.slice(1)) add('stacked-sheets', m, `open together with ${sig(roots[0]).slice(0, 60)} (${roots.length} sheets, none declared a child)`); }
    // stray-text: a stepper (− value +) showing its value twice, or a bare number beside it that is not part of it
    if (K('stray-text')) for (const g of all) {
      if (!inScope(g) || !g.matches('.progress-ctl, .stepper, [class*="-stepper"], [class*="stepper-"]')) continue; const NUM = /^[-+−]?[\d٠-٩.,:]+\s*(%|s|×)?$/;
      const shows = [...g.querySelectorAll('input:not([type=hidden]), output, *')].filter((x) => shown(x) && (x.matches('input, output') || (ownText(x) && NUM.test(txt1(x)))));
      for (const n of g.childNodes) if (n.nodeType === 3 && n.textContent.trim()) shows.push(g);
      if (shows.length > 1) add('stray-text', g, `${shows.length} value displays: ${shows.map((x) => x.matches('input') ? `[${x.value}]` : `«${txt1(x)}»`).join(' ')}`);
    }
    // truncated-title: a heading or a row's title ellipsised while its row has free width, or cut mid-glyph (hidden, no ellipsis)
    if (K('truncated-title')) for (const e of leaves) {
      if (!e.matches('h1, h2, h3, h4, h5, h6, .title, .name, [class*="title"], [class*="name"]')) continue; const s = cs(e);
      if (s.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) { const p = e.parentElement; const ps = cs(p); if (!/flex/.test(ps.display) || !ps.flexDirection.startsWith('row')) continue; const pr = p.getBoundingClientRect(); const inner = pr.width - parseFloat(ps.paddingLeft) - parseFloat(ps.paddingRight) - parseFloat(ps.borderLeftWidth) - parseFloat(ps.borderRightWidth); const kids = [...p.children].filter(shown); const used = kids.reduce((a2, c) => a2 + c.getBoundingClientRect().width, 0) + (parseFloat(ps.columnGap) || 0) * Math.max(0, kids.length - 1); if (inner - used > 24) add('truncated-title', e, `ellipsised (${e.scrollWidth}>${e.clientWidth}) with ${R0(inner - used)} px free in its row`); }
      else if (/(hidden|clip)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 2 && !/-webkit-box/.test(s.display)) add('truncated-title', e, `cut mid-glyph ${e.scrollHeight}>${e.clientHeight} (hidden, no ellipsis)`);
    }
    // scroll-cut: a scroller scrolled under the header above it, with no divider (a border / shadow on the header) and no fade
    if (K('scroll-cut')) for (const sc of all) {
      const s = cs(sc); if (!/(auto|scroll)/.test(s.overflowY) || sc.scrollTop < 1 || sc.scrollHeight <= sc.clientHeight + 1 || !inScope(sc)) continue;
      let head = sc.previousElementSibling; while (head && !shown(head)) head = head.previousElementSibling; if (!head) continue; const hr = head.getBoundingClientRect(), sr = sc.getBoundingClientRect(); if (Math.abs(hr.bottom - sr.top) > 2) continue;
      const hs = cs(head); const line = (parseFloat(hs.borderBottomWidth) > 0 && hs.borderBottomStyle !== 'none' && alphaOf(hs.borderBottomColor) > 0.05) || hs.boxShadow !== 'none' || (parseFloat(s.borderTopWidth) > 0 && alphaOf(s.borderTopColor) > 0.05);
      const fade = (s.maskImage && s.maskImage !== 'none') || (s.webkitMaskImage && s.webkitMaskImage !== 'none');
      if (!line && !fade) add('scroll-cut', sc, `scrolled ${R0(sc.scrollTop)} px under ${sig(head).slice(0, 50)} with no divider or fade`);
    }
    // scroll-cut (bottom): a sheet's or dialog's scroller with more content below, cut at its bottom edge with no fade and
    // no divider (a border / shadow on it or on the bar after it)
    if (K('scroll-cut')) for (const sc of all) {
      const s = cs(sc); if (!/(auto|scroll)/.test(s.overflowY) || !inScope(sc) || !sc.closest('.sheet, [role=dialog], .dialog')) continue; if (sc.scrollHeight - sc.scrollTop - sc.clientHeight < 2) continue;
      const r = sc.getBoundingClientRect(); if (r.height < 40 || r.bottom > vh + 1) continue; const nx = sc.nextElementSibling; const ns = nx && shown(nx) ? cs(nx) : null;
      const line = (parseFloat(s.borderBottomWidth) > 0 && alphaOf(s.borderBottomColor) > 0.05) || (ns && ((parseFloat(ns.borderTopWidth) > 0 && alphaOf(ns.borderTopColor) > 0.05) || ns.boxShadow !== 'none'));
      const fade = (s.maskImage && s.maskImage !== 'none') || (s.webkitMaskImage && s.webkitMaskImage !== 'none');
      if (!line && !fade) add('scroll-cut', sc, `more below (${R0(sc.scrollHeight - sc.scrollTop - sc.clientHeight)} px) cut hard at the bottom edge, no fade or divider`);
    }
    // misaligned-grid: groups of buttons laid one under the other in one place (a sheet's grid of actions) whose columns
    // do not share their start edge or their width
    if (K('misaligned-grid')) { const groups = []; for (const g of all) { if (!inScope(g)) continue; const bs = [...g.children].filter((c) => c.matches('.btn, .pick-btn') && shown(c)); if (bs.length < 2) continue; const rs = bs.map((b) => b.getBoundingClientRect()); const gw = g.getBoundingClientRect().width; if (rs.some((r) => r.width < gw * 0.3)) continue; /* (a grid of actions: each button a column's width, not a row of small buttons) */ const L = rtl ? Math.max(...rs.map((r) => r.right)) : Math.min(...rs.map((r) => r.left)); const row1 = rs.filter((r) => Math.abs(r.top - rs[0].top) < 4); if (row1.length < 2) continue; groups.push({ g, L, W: row1.map((r) => r.width), top: Math.min(...rs.map((r) => r.top)), bottom: Math.max(...rs.map((r) => r.bottom)) }); }
      for (let i = 0; i < groups.length; i++) for (let j = i + 1; j < groups.length; j++) { const a2 = groups[i], b2 = groups[j]; if (a2.g.contains(b2.g) || b2.g.contains(a2.g)) continue; const gap = Math.max(b2.top - a2.bottom, a2.top - b2.bottom); if (gap < 0 || gap > 72) continue; const ga = a2.g.parentElement?.closest('.sheet-body, .card, section, .settings-body'), gb = b2.g.parentElement?.closest('.sheet-body, .card, section, .settings-body'); if (!ga || ga !== gb) continue;
        const dW = Math.abs(Math.max(...a2.W) - Math.max(...b2.W)); if (Math.abs(a2.L - b2.L) > 2 || (a2.W.length === b2.W.length && dW > 3)) add('misaligned-grid', b2.g, `buttons under ${sig(a2.g).slice(0, 40)}: start edges ${r1(Math.abs(a2.L - b2.L))} px apart, widths ${a2.W.map(R0).join('/')} vs ${b2.W.map(R0).join('/')}`); } }
    // row-misaligned: a row's control not centred with its name (> 4 px), or the end controls of sibling rows not sharing one end edge
    if (K('row-misaligned')) { const ends = new Map(); for (const row of all) {
      if (!inScope(row) || !row.matches('.sheet-body .row, .settings-view .card .row, .kt-set-rows > .row') || row.matches('.switch-row')) continue; const lab = row.firstElementChild; const ctl = row.lastElementChild; if (!lab || !ctl || lab === ctl || !shown(lab) || !shown(ctl) || !(lab.textContent || '').trim()) continue;
      const a3 = lab.getBoundingClientRect(), c3 = ctl.getBoundingClientRect(); const sameLine = Math.min(a3.bottom, c3.bottom) - Math.max(a3.top, c3.top) > 0; if (!sameLine) continue;
      const d = Math.abs((a3.top + a3.bottom) / 2 - (c3.top + c3.bottom) / 2); if (d > 4) add('row-misaligned', ctl, `not centred with «${(lab.textContent || '').trim().slice(0, 24)}»: ${r1(d)} px off`);
      // (A button laid over its whole row ends where its content does: inside its own padding.)
      const r3 = row.getBoundingClientRect(), over = Math.abs(c3.left - r3.left) <= 1 && Math.abs(c3.right - r3.right) <= 1, pad = over ? parseFloat(cs(ctl).paddingInlineEnd) || 0 : 0;
      const e3 = rtl ? c3.left + pad : c3.right - pad; const p3 = row.parentElement; (ends.get(p3) || ends.set(p3, []).get(p3)).push({ ctl, e3, lab: (lab.textContent || '').trim().slice(0, 20) }); }
      for (const [, xs] of ends) { if (xs.length < 2) continue; const cnt = new Map(); for (const x of xs) { const k = Math.round(x.e3); cnt.set(k, (cnt.get(k) || 0) + 1); } const mode = [...cnt].sort((u, v) => v[1] - u[1])[0][0]; for (const x of xs) if (Math.abs(x.e3 - mode) > 2) add('row-misaligned', x.ctl, `row «${x.lab}»: its control ends ${r1(Math.abs(x.e3 - mode))} px from the other rows' end edge`); } }
    // contrast: text 4.5:1 (3:1 large or bold-large), icons of controls 3:1, over the colours really under them, dark and light
    if (K('contrast')) {
      const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
      const over = (fg, bg) => [0, 1, 2].map((i) => fg[i] * fg[3] + bg[i] * (1 - fg[3])).concat(1);
      const bgOf = (e) => { const layers = []; for (let a = e; a; a = a.parentElement) { const s = cs(a); if (s.backgroundImage && s.backgroundImage !== 'none') return null; if (a.matches('video, canvas, img')) return null; const c = colorOf(s.backgroundColor); if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.999) break; } }
        let b = [255, 255, 255, 1]; for (let i = layers.length - 1; i >= 0; i--) b = over(layers[i], b); return b; };
      const ratio = (a2, b2) => { const x = lum(a2), y = lum(b2); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
      const opac = (e) => { let o = 1; for (let a = e; a; a = a.parentElement) o *= +cs(a).opacity; return o; };
      for (const e of leaves) {
        if (e.closest('[disabled], [aria-disabled="true"], .disabled, :disabled') || e.closest('input, textarea, select')) continue; const s = cs(e); const fgc = colorOf(s.color); if (!fgc) continue; const bg = bgOf(e); if (!bg) continue;
        const fs2 = parseFloat(s.fontSize), wt = +s.fontWeight || 400; const need = fs2 >= 24 || (fs2 >= 18.66 && wt >= 700) ? 3 : 4.5; const fg = over([fgc[0], fgc[1], fgc[2], fgc[3] * opac(e)], bg); const r = ratio(fg, bg);
        if (r < need - 0.05) add('contrast', e, `text ${r.toFixed(2)}:1 < ${need} (${s.color} on rgb(${bg.slice(0, 3).map(R0).join(',')}), ${fs2}px/${wt})`);
      }
      for (const { t } of live) { if (t.closest('[disabled], [aria-disabled="true"], .disabled, :disabled') || ownText(t) || (t.textContent || '').trim()) continue; const svg = t.querySelector('svg'); if (!svg || !shown(svg)) continue; const fgc = colorOf(cs(svg).color); const bg = bgOf(svg); if (!fgc || !bg) continue; const r = ratio(over([fgc[0], fgc[1], fgc[2], fgc[3] * opac(svg)], bg), bg); if (r < 2.95) add('contrast', t, `icon ${r.toFixed(2)}:1 < 3`); }
    }
    // tiny-text: readable text under 12 px (phone) / 11 px (computer)
    if (K('tiny-text')) { const lim = pcMode ? 11 : 12; for (const e of leaves) { const fs2 = parseFloat(cs(e).fontSize); if (fs2 < lim - 0.05 && /[\p{L}\p{N}]{2,}|[\p{L}]/u.test(txt1(e))) add('tiny-text', e, `${fs2}px < ${lim}`); } }
    // unequal-row: buttons laid in one row (one parent, overlapping vertically) with different heights
    if (K('unequal-row')) { const byP = new Map(); for (const { t } of live) if (t.parentElement && t.matches('.btn, .chip, .pick-btn')) (byP.get(t.parentElement) || byP.set(t.parentElement, []).get(t.parentElement)).push(t);
      for (const [p2, bs] of byP) { if (bs.length < 2) continue; const rs = bs.map((b) => b.getBoundingClientRect()); const rows2 = []; rs.forEach((r, i) => { const row = rows2.find((x) => Math.min(x.b, r.bottom) - Math.max(x.t, r.top) > Math.min(r.height, x.b - x.t) * 0.5); if (row) { row.i.push(i); row.t = Math.min(row.t, r.top); row.b = Math.max(row.b, r.bottom); } else rows2.push({ t: r.top, b: r.bottom, i: [i] }); });
        for (const row of rows2) { if (row.i.length < 2) continue; const hs2 = row.i.map((i) => R0(rs[i].height)); if (Math.max(...hs2) - Math.min(...hs2) > 2) add('unequal-row', p2, `heights ${hs2.join('/')}`); } } }
    // missing-label / empty-icon
    if (K('missing-label')) for (const { e, t } of live) {
      if (e.matches('input, select, textarea')) { if (e.type === 'file' || e.type === 'hidden') continue; const lab = (e.labels && e.labels.length) || e.getAttribute('aria-label') || e.getAttribute('aria-labelledby') || e.getAttribute('title') || e.placeholder; if (!lab) add('missing-label', e, 'a field with no label'); continue; }
      if (!(e.getAttribute('aria-label') || e.getAttribute('title') || e.getAttribute('aria-labelledby') || (t.textContent || '').trim() || t.querySelector('img[alt]:not([alt=""])'))) add('missing-label', t, 'a control with no accessible name');
    }
    if (K('empty-icon')) { for (const img of document.querySelectorAll('img')) { if (!inScope(img) || !img.complete || img.naturalWidth > 0 || !img.getAttribute('src')) continue; const r = img.getBoundingClientRect(); if (r.width < 1 || r.height < 1 || !shown(img)) continue; add('empty-icon', img, 'a picture that failed to load, shown broken'); }
      for (const { t } of live) for (const svg of t.querySelectorAll('svg')) { if (!shown(svg)) continue; if (!svg.querySelector('path, circle, rect, line, polyline, polygon, ellipse, use, text')) add('empty-icon', t, 'an icon with nothing drawn'); } }
    // rtl-mirror: in Arabic a «back» chevron, a row's trailing «go on» chevron and a slider run the other way
    if (K('rtl-mirror') && rtl) {
      const flipped = (x, upTo) => { let n = 0; for (let a = x; a && a !== upTo; a = a.parentElement) { const m = new DOMMatrix(cs(a).transform === 'none' ? undefined : cs(a).transform); if (m.a < 0) n++; } return n % 2 === 1; };
      for (const svg of document.querySelectorAll('svg')) { if (!inScope(svg) || !shown(svg)) continue; const d = svg.querySelector('path')?.getAttribute('d') || ''; const ctl = svg.closest('button, a, [role=button], .dest-row, .list-row, .row') || svg.parentElement; if (svg.closest('[dir=ltr], .kt-player .kt-bottom, .seek')) continue;
        if (d === 'm15 18-6-6 6-6' && svg.closest('[data-icon="back"], .back, [aria-label]') && /back|رجوع|عودة|السابق/i.test(((svg.closest('[aria-label]') || {}).getAttribute?.('aria-label') || '') + (svg.closest('[data-icon]')?.dataset.icon || '')) && !flipped(svg, document.documentElement)) add('rtl-mirror', ctl, 'a «back» chevron pointing left in Arabic');
        if (d === 'm9 18 6-6-6-6' && !flipped(svg, document.documentElement) && ctl !== svg.parentElement && ctl.matches('.dest-row, .list-row, .row, button, a')) { const r = svg.getBoundingClientRect(), cr = ctl.getBoundingClientRect(); if (r.right > cr.right - 0.25 * cr.width) add('rtl-mirror', ctl, 'a trailing «go on» chevron pointing right at the row\'s right end in Arabic'); } }
      for (const e of all) if (e.matches('input[type=range]') && inScope(e) && cs(e).direction !== 'rtl' && !e.closest('[dir=ltr]') && cs(e).writingMode.startsWith('horizontal')) add('rtl-mirror', e, 'a slider running left to right in Arabic');
    }
    // safe-area (cfg.inset = the phone's navigation area under the page, simulated through --safe-bottom): a control of a
    // bar or sheet held along the bottom must stay above it
    if (K('safe-area') && cfg.inset) for (const { t } of live) { const f = fixedOf(t); if (!f || cs(f).position !== 'fixed') continue; const fr = f.getBoundingClientRect(); if (fr.bottom < vh - 2) continue; const sc = yScroller(t); let lim = Infinity; if (sc && sc !== f && f.contains(sc)) { const b = sc.getBoundingClientRect(); if (t.getBoundingClientRect().top >= b.bottom - 1) continue; lim = b.bottom; } const r = t.getBoundingClientRect(); if (r.top >= vh) continue; const rb = Math.min(r.bottom, lim); if (rb > vh - cfg.inset + 0.5) add('safe-area', t, `${r1(rb - (vh - cfg.inset))} px inside the ${cfg.inset} px navigation area`); }
    // dead-area: a pane ≥ 35 % of a dialog's visible area with nothing in it (a two-column dialog scrolled past one column's end)
    if (K('dead-area')) for (const m of modals) {
      if (!inScope(m) && cfg.scope) continue; const vis = (r, c) => ({ left: Math.max(r.left, c.left), right: Math.min(r.right, c.right), top: Math.max(r.top, c.top), bottom: Math.min(r.bottom, c.bottom) }); const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
      const mr = vis(m.getBoundingClientRect(), { left: 0, top: 0, right: vw, bottom: vh }); const A = area(mr); if (A < 1000) continue;
      const stuff = [...m.querySelectorAll('*')].filter((x) => (ownText(x) || x.matches('img, video, canvas, input, select, textarea, button, [role=button], .chip, hr') || (x.matches('svg') && !x.parentElement.closest('svg'))) && shown(x)).map((x) => x.getBoundingClientRect());
      const done2 = []; for (const p2 of m.querySelectorAll('*')) { if (done2.some((d2) => d2.contains(p2)) || !shown(p2) || p2.closest('svg')) continue; let r = vis(p2.getBoundingClientRect(), mr); for (let a = p2.parentElement; a && a !== m; a = a.parentElement) { const s = cs(a); if (s.overflowX !== 'visible' || s.overflowY !== 'visible') r = vis(r, a.getBoundingClientRect()); }
        if (area(r) < 0.35 * A) continue; if (stuff.some((q) => q.right > r.left + 2 && q.left < r.right - 2 && q.bottom > r.top + 2 && q.top < r.bottom - 2)) continue; done2.push(p2); add('dead-area', p2, `${R0(100 * area(r) / A)} % of ${sig(m).slice(0, 40)} is empty (${R0(r.right - r.left)}x${R0(r.bottom - r.top)})`); }
    }
  }
  // positions for the mirror check (a group kept left-to-right on purpose, a −/+ number line, is left out)
  const rowsOf = new Map(); const rects = live.filter(({ t }) => !hScroll(t) && !t.parentElement?.closest('[dir=ltr]')).map(({ t }) => ({ t, r: t.getBoundingClientRect() }));
  for (const x of rects) { const k = Math.round(x.r.top / 8); (rowsOf.get(k) || rowsOf.set(k, []).get(k)).push(x); }
  const pos = rects.map(({ t, r }) => ({ s: sig(t).replace(/ «.*$/, ''), cx: (r.left + r.width / 2) / vw, w: r.width / vw, rn: rowsOf.get(Math.round(r.top / 8)).length }));
  return { out, pos };
}

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// views whose buttons are clicked one by one by --dead (a click must change the state, the route, open a sheet or toast)
const DEAD_VIEWS = ['downloads', 'downloads-add', 'search', 'addons', 'tv-discover', 'tv-browse', 'anime-discover', 'anime-search', 'subs', 'capture', 'videos', 'settings-general', 'settings'];
const DEAD_SKIP = /delete|remove|clear|reset|forget|erase|wipe|restore|uninstall|quit|exit|sign out|log out|حذف|إزالة|مسح|نسيان|إعادة ضبط|استعادة/i;
const STATE = () => { const q = (s) => document.querySelectorAll(s).length; return [location.hash, document.body.innerHTML.length, q('[aria-pressed="true"]'), q('[aria-expanded="true"]'), q('.on'), q('.sheet, [role=dialog], .menu, .popover'), q('.toast, .snackbar, [role=status]:not(.kc-grid-skel):not(.kc-rows)'), document.activeElement && document.activeElement.tagName, document.querySelectorAll('input:checked').length].join('|'); };
// (A page left is kept as it was — main.ts —, with the marks of an earlier pass on its buttons: each pass marks its own.)
let passes = 0;
async function deadPass(p, name, hash, record) {
  const pass = `${++passes}:`;
  const labels = await p.evaluate(([skipSrc, pass]) => { const skip = new RegExp(skipSrc, 'i'); const out = []; const shownEl = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; }; document.querySelectorAll('button:not([disabled]):not([aria-disabled=true])').forEach((e, i) => { if (!shownEl(e) || e.closest('.nav-rail, .bottom-nav, .rail, .scrim, .sheet') || e.type === 'file') return; if (e.parentElement?.matches('.chips, .tabline, .segmented, [role=tablist]') && e.matches('[aria-pressed=true], [aria-selected=true]')) return; /* (the one already chosen of several: pressed again it stays chosen) */ const l = (e.getAttribute('aria-label') || e.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (skip.test(l) || /^(download|add|save|ok)/i.test(l) && false) return; e.dataset.swIdx = pass + i; out.push({ i, l }); }); return out.slice(0, 14); }, [DEAD_SKIP.source, pass]);
  for (const { i, l } of labels) {
    // (A click that opens the system's file chooser changes nothing in the page: the chooser itself is the change.)
    let chose = false; const onChooser = (fc) => { chose = true; void fc.setFiles([]).catch(() => undefined); }; p.on('filechooser', onChooser);
    const before = await p.evaluate(STATE); const ok = await p.evaluate((i) => { const e = document.querySelector(`[data-sw-idx="${i}"]`); if (!e) return false; e.scrollIntoView({ block: 'center' }); e.click(); return true; }, pass + i); if (!ok) continue; await wait(450);
    const after = await p.evaluate(STATE); const same = before === after && !chose; p.off('filechooser', onChooser);
    if (same) record({ rule: 'dead', ctl: `button «${l}»`, info: 'a click changed nothing (no state, route, sheet or toast)' });
    // (A sheet takes the first Escape for itself: what was begun on the page under it — a selection — is let go by a second.)
    const over = await p.evaluate(() => !!document.querySelector('.sheet'));
    await p.keyboard.press('Escape'); await wait(150); await p.evaluate(() => document.querySelectorAll('.scrim, .sheet-scrim').forEach((x) => x.click())); await wait(150);
    if (over) { await p.keyboard.press('Escape'); await wait(150); }
    if ((await p.evaluate(() => location.hash)) !== hash) { await p.evaluate((h) => { location.hash = h; }, hash); await wait(1200); }
  }
  await p.evaluate(() => window.__swTasksBack?.());
}
async function open(br, pl, lang, theme) {
  const P = PLATS[pl]; const ctx = await br.newContext(P.pc ? { viewport: { width: P.w, height: P.h } } : { viewport: { width: P.w, height: P.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });
  await F.routes(ctx, { meta: (i) => ({ videos: [1, 2, 3].map((n) => ({ id: `tt3000001:1:${n}`, season: 1, episode: n, name: `Episode ${n}`, released: '2024-01-0' + n + 'T00:00:00Z' })) }) });
  await F.anilist(ctx); if (LONG) await UA.longStrings(ctx, lang);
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
    // (Pause and resume do as a shell does — the download's state changes and the page is told —, so a button that asks for
    // it is seen to work, and one that does not is a finding; the downloads as they began are put back after the clicks.)
    const subs = new Set(); const first = tasks.map((x) => ({ ...x })); const copy = () => tasks.map((x) => ({ ...x })); const tell = () => { for (const cb of subs) cb(pc ? copy() : { tasks: copy() }); };
    const turn = (paused) => async (a) => { const x = tasks.find((y) => y.id === (typeof a === 'string' ? a : a.id)); if (x) Object.assign(x, { state: paused ? 'paused' : 'downloading', paused, downSpeed: 0 }); tell(); return {}; };
    window.__swTasksBack = () => { tasks.splice(0, tasks.length, ...first.map((x) => ({ ...x }))); tell(); };
    const api = { list: async () => (pc ? copy() : { tasks: copy() }), pause: turn(true), resume: turn(false), defaultDir: async () => (pc ? '/home/walk/Downloads' : { dir: '/storage/emulated/0/Download/Kurokawa' }), pickDir: async () => (pc ? '/home/walk/Other' : { dir: '/x' }), freeSpace: async () => 5e11 };
    // (A listener of the stub shell — onBattery, onX… — hands back its «stop» at once, as the real shell does: an async stub
    // made the Battery view's dispose throw, and every Settings view walked after it was the crash screen, audited empty.)
    if (pc) { const bridge = { platform: 'desktop', available: true, os: 'linux', ...api, onTasks: (cb) => { subs.add(cb); cb(tasks.map((x) => ({ ...x }))); return () => subs.delete(cb); }, on: () => () => {} }; window.kurokawaTools = new Proxy(bridge, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'http' ? undefined : /^on[A-Z]/.test(String(k)) ? () => () => {} : async () => undefined) }); }
    else { api.addListener = async (ev, cb) => { if (ev === 'tasksChanged') subs.add(cb); return { remove() { subs.delete(cb); } }; }; const plugin = new Proxy(api, { get: (t, k) => (k in t ? t[k] : k === 'then' || k === 'httpRequest' ? undefined : async () => ({})) }); window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android', Plugins: { KurokawaTools: plugin }, PluginHeaders: [] }; }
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
    const snapFile = path.join(SNAP, `kt-sizewalk-${pl}-${theme}${P.pc && MENU === 'rail' ? '-rail' : ''}${PART ? '-' + PART : ''}${SLICE ? '-s' + SLICE.join('of') : ''}${HUNT ? '-hunt' : ''}${LONG ? '-long' : ''}-en.json`); const snap = lang === 'en' ? {} : (fs.existsSync(snapFile) ? JSON.parse(fs.readFileSync(snapFile, 'utf8')) : null); const mine = {};
    const cfg = { min: P.min, rtl: lang === 'ar', dom: argv.includes('--dom') };
    const runView = async (name) => {
      views++; const res = await p.evaluate(audit, cfg);
      if (HUNT) { const hs = await UA.run(p, { pc: P.pc, rtl: cfg.rtl }).catch((e) => [{ kind: 'crash', ctl: 'hunt', info: String(e.message).slice(0, 120) }]); hs.push(...await UA.sliders(p, { scope: await p.evaluate(() => (document.querySelector('.sheet:last-of-type, [role=dialog]') ? '.sheet, [role=dialog]' : '')) }).catch(() => [])); for (const f of hs) record(pl, lang, theme, name, { rule: f.kind, ctl: f.ctl, info: f.info }); } if (argv.includes('--pos')) console.log('POS', lang, name, JSON.stringify(res.pos.filter((c) => /chip/.test(c.s)).map((c) => [c.s.slice(7), Math.round(c.cx * 100)]))); for (const f of res.out) record(pl, lang, theme, name, f); mine[name] = res.pos;
      if (lang === 'ar' && snap && snap[name]) { const en = snap[name]; const cnt = {}; for (const c of res.pos) { const k = c.s; cnt[k] = (cnt[k] || 0) + 1; const mates = en.filter((x) => x.s === k); const m = mates[cnt[k] - 1]; if (m && mates.length === res.pos.filter((x) => x.s === k).length && m.rn === c.rn && Math.abs(m.cx - 0.5) > 0.14 && Math.abs(c.cx - 0.5) > 0.14 && Math.sign(m.cx - 0.5) === Math.sign(c.cx - 0.5) && m.w < 0.5) record(pl, lang, theme, name, { rule: 'rtl', ctl: k, info: `not mirrored: at ${Math.round(m.cx * 100)}% in English, ${Math.round(c.cx * 100)}% in Arabic` }); } }
      if (SHOTS) await p.screenshot({ path: path.join(SHOTS, `sw-${name}-${pl}-${lang}-${theme}.png`) }).catch(() => undefined);
    };
    for (const [name, hash, prep] of VIEWS) {
      if (ONLY && !name.startsWith(ONLY)) continue; if (PART && (PART === 'settings') !== name.startsWith('settings-')) continue; if (SLICE && VIEWS.findIndex((v) => v[0] === name) % SLICE[1] !== SLICE[0]) continue;
      try {
        await p.evaluate((h) => { location.hash = h; }, hash); await wait(2300);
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
