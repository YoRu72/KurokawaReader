// AniList profiles, the entry: the avatar at the end of the Anime top bar (a tap: My profile; a long press or a right
// click: the quick menu), and a user's page — banner, avatar, name, three figures, the bio, Follow / Compare (someone
// else's) or Edit (one's own), the sections as a scrolling tab row (phone) or a list down the side (computer). Every
// section paints its kept copy at once and asks AniList behind it (views/animeNet.ts netLoad); none waits on a busy
// AniList. Routes (no new route in the start's router): #/anime?tab=user&q=<name>[~<section>] (no name: one's own),
// tab=notifs, tab=finduser, tab=compare&q=<name>.
import { h, icon, openSheet, toast, clampable } from '../ui/dom';
import { titleMenu, animeItem } from '../ui/titleMenu';
import { t } from '../i18n';
import { navigate, back as goBack } from '../router';
import { openExternal } from '../native';
import * as al from '../anilist';
import * as P from '../anime/alProfile';
import { netLoad, scope } from './animeNet';
import { whileAlive } from '../ui/liveEvents';
import { ready } from '../anime/listCache';
import { getSettings } from '../settings';
import { styles, ava, cover, bidi, ago, num, ic, isPc, SECTIONS, type Section, type Ctx } from './aniProfileUi';

type View = HTMLElement & { dispose?: () => void };
const SITE = 'https://anilist.co';

/* ---------------------------------------------------------------- the avatar */
let unreadAt = 0;
/** Fills the avatar button of the Anime top bar, and keeps it current. */
export function mountAvatar(btn: HTMLButtonElement): void {
  styles();
  const draw = () => {
    const u = al.user(); const ended = !u ? al.expired() : null;
    btn.className = 'al-ava-btn' + (ended ? ' ended' : '');
    btn.removeAttribute('data-tip');
    if (u) {
      const n = P.keptUnread();
      btn.replaceChildren(ava(u), ...(n ? [h('span', { class: 'ap-dot' })] : []));
      btn.setAttribute('aria-label', n ? t('apAvatarUnread', { name: u.name, n }) : t('apAvatar', { name: u.name }));
      btn.setAttribute('aria-haspopup', 'menu');
    } else if (ended) {
      btn.replaceChildren(ava(ended), h('span', { class: 'ap-renew' }, icon('refresh')));
      btn.setAttribute('aria-label', t('apEndedTitle')); btn.removeAttribute('aria-haspopup');
    } else {
      btn.replaceChildren(icon('user')); btn.setAttribute('aria-label', t('apSignIn')); btn.title = t('apSignIn'); btn.dataset.tip = t('apSignIn'); btn.removeAttribute('aria-haspopup');
    }
  };
  draw();
  whileAlive(btn, ['kt-al-account', 'kt-al-unread'], draw);
  btn.addEventListener('click', () => {
    if (al.linked()) navigate('/anime?tab=user');
    else if (al.expired()) signInAgain(btn);
    else void signIn();
  });
  // (A long press, a right click, the menu key or ↓: the quick menu.)
  let held = 0;
  btn.addEventListener('pointerdown', (e) => { if (e.button !== 0 || !al.linked()) return; held = window.setTimeout(() => { held = -1; quickMenu(btn, e); }, 500); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) btn.addEventListener(ev, () => { if (held > 0) window.clearTimeout(held); });
  btn.addEventListener('click', (e) => { if (held === -1) { held = 0; e.stopImmediatePropagation(); } }, true);
  btn.addEventListener('contextmenu', (e) => { if (!al.linked()) return; e.preventDefault(); if (held === -1) return; quickMenu(btn, e); });
  btn.addEventListener('keydown', (e) => { if ((e.key === 'ArrowDown' || e.key === 'ContextMenu') && al.linked()) { e.preventDefault(); quickMenu(btn); } });
  // (The unread count asked behind everything else, at most every five minutes.)
  if (al.linked() && Date.now() - unreadAt > 300000) { unreadAt = Date.now(); void P.unreadCount().catch(() => { unreadAt = 0; }); }
  void P.flushOps();
}
async function signIn(): Promise<void> { const m = await import('./anilistLink'); await m.anilistSignIn(() => { window.dispatchEvent(new Event('kt-al-account')); toast(t('apSignedIn')); }); }

/** The quick menu: the account, My profile, Notifications, Find a user, Sign out. */
export function quickMenu(btn: HTMLElement, e?: Event): void {
  const u = al.user(); if (!u) return;
  const r = btn.getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl';
  const sh = openSheet(t('apMenu'), t('close'), { at: e && e.type === 'contextmenu' ? e : { x: rtl ? r.left : r.right - 260, y: r.bottom + 4 }, menu: true });
  sh.el.classList.add('ap-panel');
  const n = P.keptUnread();
  const row = (ico: string, label: string, go: () => void, extra?: HTMLElement) => h('button', { type: 'button', class: 'ap-qm-row', role: 'menuitem', onclick: () => { sh.close(); go(); } }, ic(ico), h('span', null, label), extra ?? null);
  sh.body.append(h('div', { class: 'ap-qm', role: 'menu', 'aria-label': t('apMenu') },
    h('div', { class: 'ap-qm-acc' }, ava(u), h('div', null, h('b', null, bidi(u.name)), h('small', null, 'AniList'))),
    row('user', t('apMyProfile'), () => navigate('/anime?tab=user')),
    row('bell', t('apNotifications'), () => openNotifications(btn), n ? h('span', { class: 'ap-count', 'aria-label': t('apUnreadN', { n }) }, num(n)) : undefined),
    row('search', t('apFindUser'), () => openFindUser()),
    row('signOut', t('apSignOut'), () => { al.unlink(); window.dispatchEvent(new Event('kt-al-account')); toast(t('apSignedOut')); })));
}
/** Notifications: a panel under the avatar on a computer, a page of its own on a phone. */
export function openNotifications(anchor?: HTMLElement | null): void {
  if (isPc() && anchor?.isConnected) void import('./aniProfileMore').then((m) => m.notifPanel(anchor));
  else navigate('/anime?tab=notifs');
}
export function openFindUser(): void { if (isPc()) void import('./aniProfileSocial').then((m) => m.findUserDialog()); else navigate('/anime?tab=finduser'); }

/** The sign-in has ended: Later / Sign in again; what waits to be sent stays. A panel under the avatar on a computer. */
export function signInAgain(anchor?: HTMLElement): void {
  styles();
  const r = anchor?.getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl';
  const sh = openSheet(t('apEndedTitle'), t('close'), isPc() && r ? { at: { x: rtl ? r.left : r.right - 400, y: r.bottom + 6 } } : {});
  sh.el.classList.add('ap-panel', 'ap-ended');
  const waiting = Object.keys(al.pendingEntries()).length + P.pendingOps().length;
  sh.body.append(h('p', { class: 'ap-sheet-txt' }, t('apEndedBody')), ...(waiting ? [h('p', { class: 'ap-sheet-txt ap-waiting' }, t('apEndedWaiting', { n: waiting }))] : []));
  sh.actions.append(h('div', { class: 'ap-two' },
    h('button', { type: 'button', class: 'btn', onclick: () => sh.close() }, t('apLater')),
    h('button', { type: 'button', class: 'btn ap-follow', onclick: () => { sh.close(); void signIn(); } }, t('apSignInAgain'))));
}

/* ---------------------------------------------------------------- the pages */
/** The page of a profile tab (`tab` user / notifs / finduser / compare). */
export function profileRoute(tab: string, q?: string): View {
  styles();
  if (tab === 'notifs') return host((v, sig) => import('./aniProfileMore').then((m) => m.notifPage(v, sig)));
  if (tab === 'finduser') return host((v) => import('./aniProfileSocial').then((m) => m.findUserPage(v)));
  if (tab === 'compare') return host((v, sig) => import('./aniProfileMore').then((m) => m.comparePage(v, q ?? '', sig)));
  return profilePage(q);
}
/** A view filled by a section module once it is here. */
function host(fill: (v: View, signal: AbortSignal) => Promise<void>): View {
  const sc = scope(); const v = h('div', { class: 'view ap-view' + (isPc() ? ' ap-pc' : '') }) as View;
  v.dispose = () => sc.stop(); void ready().then(() => fill(v, sc.next()));
  return v;
}
/** The top of a page of its own: Back, a title. */
export function pageTop(title: string, sub?: string, ...end: HTMLElement[]): HTMLElement {
  return h('header', { class: 'topbar ap-page-top' }, h('button', { type: 'button', class: 'ap-round flat back', 'aria-label': t('back'), onclick: () => goBack('/anime') }, icon('back')), h('h1', null, title, sub ? h('small', null, bidi(sub)) : null), ...end);
}
export function lockPage(kind: 'private' | 'missing', name: string): HTMLElement {
  return h('div', { class: 'ap-lock', role: 'status' }, h('span', { class: 'g' }, icon('lock')),
    h('h2', null, kind === 'private' ? t('apPrivateTitle') : t('apMissingTitle')), h('p', null, kind === 'private' ? t('apPrivateBody') : t('apMissingBody', { name })),
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', onclick: () => goBack('/anime') }, t('back')),
      h('button', { type: 'button', class: 'btn ap-btn-out', onclick: () => void openExternal(`${SITE}/user/${encodeURIComponent(name)}`) }, icon('external'), t('apOpenOnAniList'))));
}
type Gone = { gone: 'private' | 'missing' };

function profilePage(q?: string): View {
  const [raw, secRaw] = (q ?? '').split('~'); const name = raw || undefined; const me = P.isMe(name);
  const pc = isPc(); const sc = scope(); const signal = sc.next();
  const v = h('div', { class: 'view ap-view' + (pc ? ' ap-pc' : '') }) as View;
  const body = h('div', { class: 'body' });
  if (me && !al.linked()) {
    const ended = al.expired();
    v.append(pageTop(t('apProfile')), h('div', { class: 'ap-lock' }, h('span', { class: 'g' }, icon('user')), h('h2', null, ended ? t('apEndedTitle') : t('apSignInTitle')), h('p', null, ended ? t('apEndedBody') : t('apSignInBody')),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn ap-follow', onclick: () => void signIn() }, ended ? t('apSignInAgain') : t('apSignIn')))));
    return v;
  }
  const mini = h('div', { class: 'ap-mini' }); v.append(mini, body);
  let section: Section = (SECTIONS.find((s) => s[0] === secRaw)?.[0]) ?? 'overview';
  let built: { hero: HTMLElement; tabs: HTMLElement; side: HTMLElement | null; sec: HTMLElement } | null = null;
  let user: P.PUser | null = null; let secScope = scope(); let io: IntersectionObserver | null = null;
  // (One's own page in the profile font while it is shown — views/aniProfileFont.ts, loaded only when there is one.)
  let fontOff: () => void = () => undefined; let shut = false;
  const setFont = (f: string | undefined, onFail?: () => void) => { if (!me || (!f && !v.classList.contains('ap-font'))) return; void import('./aniProfileFont').then((m) => { if (shut) return; fontOff(); fontOff = m.applyFont(v, f, onFail); }); };
  setFont(getSettings().profileFont);
  v.dispose = () => { shut = true; fontOff(); sc.stop(); secScope.stop(); io?.disconnect(); };
  // (The chosen tab brought into the strip's sight — the strip alone scrolled, not the page; again on the next frame, as a
  // page opened straight on a section is not in the document yet when its tab is chosen.)
  const showTab = (strip: HTMLElement, b: HTMLElement) => {
    const run = () => { const r = b.getBoundingClientRect(), sr = strip.getBoundingClientRect(); if (!sr.width) return; if (r.left < sr.left) strip.scrollLeft -= sr.left - r.left + 24; else if (r.right > sr.right) strip.scrollLeft += r.right - sr.right + 24; };
    run(); requestAnimationFrame(run);
  };
  const ctx = (): Ctx => ({ me, user: user!, pc, signal: secScope.next(), go: (s, sub) => open(s, sub), refresh: () => load() });
  const open = (s: Section, sub?: string) => {
    section = s; if (!built || !user) return;
    for (const b of [...built.tabs.querySelectorAll<HTMLElement>('[data-sec]'), ...(built.side?.querySelectorAll<HTMLElement>('[data-sec]') ?? [])]) {
      const on = b.dataset.sec === s; if (b.getAttribute('role') === 'tab') { b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; } else if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
      if (on && b.getAttribute('role') === 'tab') showTab(built.tabs, b);
    }
    secScope.stop(); secScope = scope(); const c = { ...ctx(), sub }; const host = built.sec; host.replaceChildren(); host.setAttribute('aria-labelledby', `ap-tab-${s}`);
    const fill = (p: Promise<{ [k: string]: unknown }>, f: (m: never) => void) => void p.then((m) => { if (!c.signal.aborted) f(m as never); });
    if (s === 'overview') overview(c, host);
    else if (s === 'list') fill(import('./aniProfileList'), (m: typeof import('./aniProfileList')) => m.listSection(c, host));
    else if (s === 'favourites' || s === 'stats') fill(import('./aniProfileFav'), (m: typeof import('./aniProfileFav')) => (s === 'stats' ? m.statsSection(c, host) : m.favSection(c, host)));
    else fill(import('./aniProfileSocial'), (m: typeof import('./aniProfileSocial')) => (s === 'activity' ? m.activitySection(c, host) : s === 'social' ? m.socialSection(c, host) : m.reviewsSection(c, host)));
    // (Back to the section's start when it is changed lower down the page.)
    const top = built.tabs.getBoundingClientRect().top; if (!pc && top <= 64 && v.classList.contains('collapsed')) window.scrollTo({ top: window.scrollY + built.sec.getBoundingClientRect().top - 110 });
  };
  const followBtn = (u: P.PUser, cls = '') => {
    const b = h('button', { type: 'button', class: `btn ap-follow ${cls}` }) as HTMLButtonElement;
    const set = (on: boolean) => { b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); b.replaceChildren(icon(on ? 'check' : 'plus'), on ? t('apFollowing') : t('apFollow')); };
    set(u.isFollowing);
    b.onclick = () => { const want = !u.isFollowing; u.isFollowing = want; set(want); for (const o of v.querySelectorAll<HTMLButtonElement>('.ap-follow[aria-pressed]')) if (o !== b) o.dispatchEvent(new CustomEvent('ap-sync')); void P.change({ k: 'follow', userId: u.id, on: want }).then((r) => { if (!r.sent) toast(t('apKeptForLater')); }, (e) => { u.isFollowing = !want; set(!want); toast(String((e as Error)?.message ?? e), 'error'); }); };
    b.addEventListener('ap-sync', () => set(u.isFollowing));
    return b;
  };
  const moreMenu = (u: P.PUser, e: Event) => {
    const sh = openSheet(t('apMore'), t('close'), { at: e, menu: true }); sh.el.classList.add('ap-panel');
    const row = (i: string, l: string, f: () => void) => h('button', { type: 'button', class: 'ap-qm-row', role: 'menuitem', onclick: () => { sh.close(); f(); } }, icon(i), h('span', null, l));
    sh.body.append(h('div', { class: 'ap-qm', role: 'menu' }, row('external', t('apOpenOnAniList'), () => void openExternal(u.url)),
      row('copy', t('apCopyLink'), () => void navigator.clipboard?.writeText(u.url).then(() => toast(t('apLinkCopied')), () => toast(u.url))),
      ...(al.linked() && !me ? [row('swap', t('apCompare'), () => navigate(`/anime?tab=compare&q=${encodeURIComponent(u.name)}`))] : [])));
    // (One's own page: its font first.)
    if (me) sh.body.firstElementChild!.prepend(row('type', t('apFont'), () => void import('./aniProfileFont').then((m) => m.fontSheet((f) => setFont(f, () => toast(t('apFontFailed'), 'error'))))));
  };
  const moreBtn = (u: P.PUser, cls: string) => h('button', { type: 'button', class: `${cls} ap-more`, 'aria-label': t('apMore'), 'aria-haspopup': 'menu', onclick: (e: Event) => moreMenu(u, e) }, icon('more'));
  const hero = (u: P.PUser): HTMLElement => {
    const back = h('button', { type: 'button', class: 'ap-round back', 'aria-label': t('back'), onclick: () => goBack('/anime') }, icon('back'));
    const tools = me ? [h('button', { type: 'button', class: 'ap-round', 'aria-label': t('apFindUser'), onclick: () => openFindUser() }, icon('search')), h('button', { type: 'button', class: 'ap-round', 'aria-label': t('apNotifications'), onclick: (e: Event) => openNotifications(e.currentTarget as HTMLElement) }, icon('bell')), moreBtn(u, 'ap-round')]
      : [h('button', { type: 'button', class: 'ap-round', 'aria-label': t('apMore'), 'aria-haspopup': 'menu', onclick: (e: Event) => moreMenu(u, e) }, icon('more'))];
    const banner = h('div', { class: 'ap-banner', style: u.banner ? { backgroundImage: `url("${u.banner.replace(/"/g, '%22')}")` } : undefined });
    const badges = [...(u.donator ? [h('span', { class: 'ap-badge' }, u.badge && u.badge !== 'Donator' ? bidi(u.badge) : t('apDonator'))] : []), ...(!me && u.isFollower ? [h('span', { class: 'ap-badge follows' }, t('apFollowsYou'))] : [])];
    const name = h('div', { class: 'ap-name' }, h('h1', null, bidi(u.name)), ...badges);
    const figs: [string, string][] = [[num(u.stats.count), t('apTitles')], [num(Number((u.stats.minutes / 1440).toFixed(1))), t('apDaysWatched')], [P.mean100(u.stats.mean), t('apMeanScore')]];
    if (pc) {
      const acts = me ? [h('button', { type: 'button', class: 'btn', onclick: () => void openExternal(`${SITE}/settings`) }, icon('pencil'), t('apEdit')), h('button', { type: 'button', class: 'ap-round flat', 'aria-label': t('apFindUser'), onclick: () => openFindUser() }, icon('search')), h('button', { type: 'button', class: 'ap-round flat', 'aria-label': t('apNotifications'), onclick: (e: Event) => openNotifications(e.currentTarget as HTMLElement) }, icon('bell')), moreBtn(u, 'ap-round flat')]
        : [followBtn(u), ...(al.linked() ? [h('button', { type: 'button', class: 'btn ap-btn-out', onclick: () => navigate(`/anime?tab=compare&q=${encodeURIComponent(u.name)}`) }, icon('swap'), t('apCompare'))] : []), h('button', { type: 'button', class: 'ap-round flat', 'aria-label': t('apMore'), 'aria-haspopup': 'menu', onclick: (e: Event) => moreMenu(u, e) }, icon('more'))];
      return h('div', { class: 'ap-hero' }, banner, h('div', { class: 'ap-hero-top' }, back), h('div', { class: 'ap-id' }, ava(u), h('div', { class: 'ap-idtext' }, name, h('div', { class: 'ap-figline' }, ...figs.map(([n, l]) => h('span', null, h('b', null, n), ' ', l))), bioEl(u)), h('div', { class: 'ap-pcacts' }, ...acts)));
    }
    const acts = me ? [h('button', { type: 'button', class: 'btn on', onclick: () => void openExternal(`${SITE}/settings`) }, icon('pencil'), t('apEdit')), h('button', { type: 'button', class: 'btn out', onclick: () => void openExternal(u.url) }, icon('external'), t('apOpenOnAniList'))]
      : [followBtn(u), al.linked() ? h('button', { type: 'button', class: 'btn out', onclick: () => navigate(`/anime?tab=compare&q=${encodeURIComponent(u.name)}`) }, icon('swap'), t('apCompare')) : h('button', { type: 'button', class: 'btn out', onclick: () => void openExternal(u.url) }, icon('external'), t('apOpenOnAniList'))];
    return h('div', { class: 'ap-hero' }, banner, h('div', { class: 'ap-hero-top' }, back, h('span', { class: 'sp' }), ...tools), h('div', { class: 'ap-id' }, ava(u), name), bioEl(u),
      h('div', { class: 'ap-figs' }, ...figs.map(([n, l]) => h('div', { class: 'ap-fig' }, h('b', null, n), h('small', null, l)))),
      h('div', { class: 'ap-acts' }, ...acts));
  };
  const bioEl = (u: P.PUser): HTMLElement => { const text = P.plain(u.about); if (!text) return h('div'); const p = h('div', { class: 'ap-bio-text', dir: 'auto' }, text); return h('div', { class: 'ap-bio' }, ...clampable(p, t('apShowMore'), t('apShowLess'), 2)); };
  const miniBar = (u: P.PUser) => mini.replaceChildren(h('div', null, h('button', { type: 'button', class: 'ap-round flat back', 'aria-label': t('back'), onclick: () => goBack('/anime') }, icon('back')), ava(u), h('b', null, bidi(u.name)),
    me ? h('button', { type: 'button', class: 'ap-round flat', 'aria-label': t('apEdit'), onclick: () => void openExternal(`${SITE}/settings`) }, icon('pencil')) : followBtn(u)));
  const build = (u: P.PUser, box: HTMLElement) => {
    const tabs = h('div', { class: 'ap-tabs', role: 'tablist', 'aria-label': t('apSections'), hidden: pc },
      ...SECTIONS.map(([k, key]) => h('button', { type: 'button', class: 'ap-tab', role: 'tab', id: `ap-tab-${k}`, 'data-sec': k, 'aria-selected': 'false', 'aria-controls': 'ap-sec', onclick: () => open(k) }, t(key as 'apOverview'))));
    // (← → between the tabs, as a tab row is walked.)
    tabs.addEventListener('keydown', (e) => { const all = [...tabs.querySelectorAll<HTMLElement>('[role=tab]')]; const i = all.indexOf(document.activeElement as HTMLElement); if (i < 0) return; const rtl = document.documentElement.dir === 'rtl'; const d = e.key === 'ArrowRight' ? (rtl ? -1 : 1) : e.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0; if (!d) return; e.preventDefault(); const n = all[(i + d + all.length) % all.length]; n.focus(); n.click(); });
    const sec = h('section', { class: 'ap-sec', id: 'ap-sec', role: pc ? 'region' : 'tabpanel', tabindex: '-1' });
    const side = pc ? h('nav', { class: 'ap-side', 'aria-label': t('apSections') }, ...SECTIONS.map(([k, key, i]) => h('button', { type: 'button', class: 'ap-side-item', 'data-sec': k, onclick: () => open(k) }, ic(i), t(key as 'apOverview')))) : null;
    const he = hero(u);
    built = { hero: he, tabs, side, sec };
    box.replaceChildren(he, tabs, pc ? h('div', { class: 'ap-main' }, side!, sec) : sec);
    if (!pc) {
      miniBar(u);
      io = new IntersectionObserver(([x]) => v.classList.toggle('collapsed', !x.isIntersecting && x.boundingClientRect.top < 0), { threshold: 0 });
      const mark = h('div', { 'aria-hidden': 'true', style: { height: '1px' } }); he.querySelector('.ap-id')!.after(mark); io.observe(mark);
    }
    open(section);
  };
  const load = () => netLoad<P.PUser | Gone>({
    host: body, signal, key: P.userKey(name),
    ask: (net) => P.userProfile(name, net).catch((e) => { const k = P.missingKind(e); if (k) return { gone: k } as Gone; throw e; }),
    empty: (x) => 'gone' in x,
    show: (x, box) => {
      if ('gone' in x) { built = null; mini.replaceChildren(); v.prepend(pageTop(t('apProfile'))); box.replaceChildren(lockPage(x.gone, name ?? '')); return; }
      user = x; recent(x);
      if (!built || !box.contains(built.sec)) { build(x, box); return; }
      // (Asked again: the top drawn anew, the section left as it is.)
      const he = hero(x); built.hero.replaceWith(he); built.hero = he; if (!pc) { miniBar(x); he.querySelector('.ap-id')!.after(h('div', { 'aria-hidden': 'true', style: { height: '1px' } })); const mk = he.querySelector('.ap-id')!.nextElementSibling!; io?.disconnect(); io?.observe(mk); }
    },
  });
  load();
  return v;
}
/** Kept to show under «Recently viewed» in Find a user. */
function recent(u: P.PUser): void {
  if (P.isMe(u.name)) return;
  try { const k = 'kt.al.recentUsers'; const was = (JSON.parse(localStorage.getItem(k) ?? '[]') as P.PSocialUser[]).filter((x) => x.id !== u.id); localStorage.setItem(k, JSON.stringify([{ id: u.id, name: u.name, avatar: u.avatar, count: u.stats.count, isFollowing: u.isFollowing, isFollower: u.isFollower }, ...was].slice(0, 8))); } catch { /* full */ }
}

/* ---------------------------------------------------------------- Overview */
const block = (title: string, see: (() => void) | null, ...kids: (HTMLElement | null)[]) => h('div', { class: 'ap-block ap-card' }, h('div', { class: 'ap-block-h' }, h('h2', null, title), see ? h('button', { type: 'button', class: 'see', onclick: see }, t('apSeeAll')) : null), ...kids);
/** One line of what someone did: «watched episode 5 of …», «completed …», «plans to watch …». */
export function actLine(a: P.PActivity): (string | HTMLElement)[] {
  const title = h('b', null, bidi(a.media?.title ?? '')); const s = (a.status ?? '').toLowerCase();
  // (AniList writes a span as «1 - 2»: «episodes 1–2».)
  const ep = (a.progress ?? '').replace(/\s*-\s*/g, '–'); const many = ep.includes('–');
  const parts = (key: Parameters<typeof t>[0], vars?: Record<string, string>) => { const txt = t(key, vars); const [x, y] = txt.split('{title}'); return y === undefined ? [txt, ' ', title] : [x, title, y]; };
  if (/watched episode/.test(s)) return parts(/rewatched/.test(s) ? (many ? 'apActRewatchedMany' : 'apActRewatched') : many ? 'apActWatchedMany' : 'apActWatched', { ep });
  if (/completed/.test(s)) return parts('apActCompleted');
  if (/plans to watch/.test(s)) return parts('apActPlans');
  if (/dropped/.test(s)) return parts('apActDropped');
  if (/paused/.test(s)) return parts('apActPaused');
  return [a.status ?? '', ' ', title];
}
// (The five largest in colour, the rest of the bar left as its track.)
export function genreBar(genres: P.Stats['genres'], max = 5): HTMLElement {
  const top = genres.slice(0, max); const total = genres.reduce((s, g) => s + g.count, 0) || 1;
  return h('div', { class: 'ap-genres' }, h('div', { class: 'bar', role: 'img', 'aria-label': top.map((g) => `${g.genre} ${Math.round((g.count / total) * 100)}%`).join(', ') }, ...top.map((g, i) => h('i', { class: `ap-c${i % 6}`, style: { width: `${(g.count / total) * 100}%`, flex: '0 0 auto' } }))),
    h('div', { class: 'ap-legend' }, ...top.slice(0, 4).map((g, i) => h('span', null, h('i', { class: `ap-c${i}` }), bidi(g.genre), h('b', null, `${Math.round((g.count / total) * 100)}%`)))));
}
function overview(c: Ctx, host: HTMLElement): void {
  const u = c.user;
  const favs = u.favs.anime.length ? block(t('apFavourites'), () => c.go('favourites'), h('div', { class: 'ap-strip' }, ...u.favs.anime.slice(0, 12).map((m) => titleMenu(h('button', { type: 'button', class: 'ap-fav', 'aria-label': m.name, onclick: () => navigate(`/anime/${m.id}`) }, cover(m)), animeItem({ id: m.id, title: m.name }))))) : null;
  const actHost = h('div'); const watchHost = h('div', { class: 'ap-watchgrid' });
  const acts = block(t('apRecentActivity'), () => c.go('activity'), actHost);
  const genres = u.stats.genres.length ? block(t('apGenres'), null, genreBar(u.stats.genres)) : null;
  const watching = block(t('apWatchingNow'), () => c.go('list', 'CURRENT'), watchHost);
  host.replaceChildren(c.pc ? h('div', { class: 'ap-over' }, h('div', null, favs, genres, watching), h('div', null, acts)) : h('div', null, favs, acts, genres, watching));
  netLoad<{ items: P.PActivity[]; hasNext: boolean }>({ host: actHost, signal: c.signal, key: P.actKey(u.id, 'user'), ask: (net) => P.activity(u.id, 'user', 1, net),
    show: (v, box) => box.replaceChildren(...(v.items.length ? v.items.slice(0, c.pc ? 4 : 3).map((a) => h('div', { class: 'ap-act-row' }, a.media ? cover(a.media) : ava(a.user), h('div', null, h('p', null, h('b', null, bidi(a.user.name)), ' ', ...(a.kind === 'list' ? actLine(a) : [h('span', { dir: 'auto' }, P.plain(a.text).slice(0, 140))])), h('small', null, ago(a.createdAt))))) : [h('p', { class: 'ap-empty' }, t('apNoActivity'))])) });
  netLoad<P.PLists>({ host: watchHost, signal: c.signal, key: P.listKey(u.id), ask: (net) => P.userList(u.id, net),
    show: (l, box) => { const cur = Object.values(l.entries).filter((e) => e.status === 'CURRENT' || e.status === 'REPEATING').sort((a, b) => b.updatedAt - a.updatedAt).slice(0, c.pc ? 6 : 4);
      box.replaceChildren(...(cur.length ? cur.map((e) => titleMenu(h('button', { type: 'button', class: 'ap-watch', onclick: () => navigate(`/anime/${e.media.id}`) }, cover(e.media), h('div', null, h('b', null, bidi(e.media.title)), h('small', { class: 'ap-time' }, `${num(e.progress)} / ${e.media.episodes ? num(e.media.episodes) : '?'}`), h('div', { class: 'ap-prog' }, h('i', { style: { width: `${e.media.episodes ? Math.min(100, (e.progress / e.media.episodes) * 100) : 0}%` } })))), animeItem(e.media))) : [h('p', { class: 'ap-empty' }, t('apNothingWatching'))])); } });
}
