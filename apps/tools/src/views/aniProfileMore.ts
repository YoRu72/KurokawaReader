// The viewer's notifications (grouped New / Earlier; a panel under the avatar on a computer, a page on a phone) and
// Compare with another user (the affinity of the scores both gave; the titles both have, and the ones only one has).
import { h, icon, openSheet, toast } from '../ui/dom';
import { t } from '../i18n';
import { navigate } from '../router';
import * as al from '../anilist';
import * as P from '../anime/alProfile';
import { netLoad } from './animeNet';
import { cover, ava, bidi, ago, num, isPc, styles } from './aniProfileUi';
import { pageTop, lockPage } from './aniProfile';

/* ---------------------------------------------------------------- notifications */
/** A notification's words, the user's name and the title in their own direction. */
function words(n: P.PNotif): (string | HTMLElement)[] {
  const key = ({ AIRING: 'apNAiring', FOLLOWING: 'apNFollowing', ACTIVITY_REPLY: 'apNReply', ACTIVITY_REPLY_SUBSCRIBED: 'apNReplySub', ACTIVITY_LIKE: 'apNLike', ACTIVITY_REPLY_LIKE: 'apNReplyLike', ACTIVITY_MENTION: 'apNMention', ACTIVITY_MESSAGE: 'apNMessage', RELATED_MEDIA_ADDITION: 'apNRelated', MEDIA_DATA_CHANGE: 'apNDataChange', MEDIA_MERGE: 'apNMerge', MEDIA_DELETION: 'apNDeletion' } as Record<string, Parameters<typeof t>[0]>)[n.type];
  if (!key) return [n.context ?? n.type];
  const txt = t(key, n.episode !== undefined ? { ep: n.episode } : undefined);
  const out: (string | HTMLElement)[] = []; let rest = txt;
  for (;;) { const m = /\{(user|title)\}/.exec(rest); if (!m) { out.push(rest); break; } out.push(rest.slice(0, m.index)); out.push(m[1] === 'user' ? h('b', null, bidi(n.user?.name ?? '')) : h('b', null, bidi(n.media?.title ?? n.context ?? ''))); rest = rest.slice(m.index + m[0].length); }
  return out;
}
function notifList(v: P.PNotifs, close?: () => void): HTMLElement {
  if (!v.items.length) return h('p', { class: 'ap-empty' }, t('apNoNotifs'));
  const row = (n: P.PNotif, unread: boolean) => h('button', { type: 'button', class: 'apn-row' + (unread ? ' unread' : ''), onclick: () => { close?.(); if (n.user && (n.type === 'FOLLOWING')) navigate(`/anime?tab=user&q=${encodeURIComponent(n.user.name)}`); else if (n.media) navigate(`/anime/${n.media.id}`); else if (n.user) navigate(`/anime?tab=user&q=${encodeURIComponent(n.user.name)}`); } },
    n.media && !n.user ? cover(n.media) : ava(n.user), h('div', null, h('p', null, ...words(n)), h('small', { class: 'ap-time' }, ago(n.createdAt))), unread ? h('span', { class: 'sr-only' }, t('apNotifNew')) : null);
  const fresh = v.items.slice(0, v.unread); const old = v.items.slice(v.unread);
  return h('div', { class: 'apn-list' }, ...(fresh.length ? [h('div', { class: 'apn-h' }, t('apNotifNew')), ...fresh.map((n) => row(n, true))] : []), ...(old.length ? [h('div', { class: 'apn-h' }, t('apNotifEarlier')), ...old.map((n) => row(n, false))] : []));
}
const loadNotifs = (host: HTMLElement, signal: AbortSignal, close?: () => void) => netLoad<P.PNotifs>({ host, signal, key: P.NOTIF_KEY, ask: (net) => P.notifications(true, net), empty: () => false,
  show: (v, box) => box.replaceChildren(notifList(v, close)) });
export function notifPanel(anchor: HTMLElement): void {
  styles(); const r = anchor.getBoundingClientRect(); const rtl = document.documentElement.dir === 'rtl';
  const ctl = new AbortController();
  const sh = openSheet(t('apNotifications'), t('close'), { at: { x: rtl ? r.left : Math.max(8, r.right - 400), y: r.bottom + 6 }, onClose: () => ctl.abort() });
  sh.el.classList.add('ap-panel', 'apn-panel');
  const host = h('div'); sh.body.append(host); loadNotifs(host, ctl.signal, () => sh.close());
}
export async function notifPage(v: HTMLElement, signal: AbortSignal): Promise<void> {
  if (!al.linked()) { navigate('/anime?tab=user', true); return; }
  const host = h('div'); v.append(pageTop(t('apNotifications')), h('div', { class: 'body' }, h('div', { class: 'ap-page' }, host))); loadNotifs(host, signal);
}

/* ---------------------------------------------------------------- compare */
function ring(p: number | null): HTMLElement {
  const R = 33, C = 2 * Math.PI * R; const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 76 76'); svg.setAttribute('aria-hidden', 'true');
  for (const [cls, len] of ([['bg', C], ['fg', ((p ?? 0) / 100) * C]] as [string, number][]).filter(([c, l]) => c === 'bg' || l > 0)) { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', '38'); c.setAttribute('cy', '38'); c.setAttribute('r', String(R)); c.setAttribute('class', cls); c.setAttribute('stroke-dasharray', `${len} ${C}`); svg.append(c); }
  return h('div', { class: 'apc-ring', role: 'img', 'aria-label': p === null ? t('apAffinityNone') : `${t('apAffinity')} ${p}%` }, svg, h('span', { dir: 'ltr' }, p === null ? '—' : `${num(p)}%`));
}
export async function comparePage(v: HTMLElement, name: string, signal: AbortSignal): Promise<void> {
  const me = al.user(); if (isPc()) v.classList.add('ap-pc');
  if (!me) { navigate('/anime?tab=user', true); return; }
  const host = h('div'); v.append(pageTop(t('apCompareTitle'), `${me.name} · ${name}`), h('div', { class: 'body' }, h('div', { class: 'ap-page apc' }, host)));
  type Both = { gone?: 'private' | 'missing'; mine?: P.PLists; theirs?: P.PLists; user?: P.PUser };
  netLoad<Both>({ host, signal, key: `alp:c:${name.toLowerCase()}`, empty: (x) => !!x.gone,
    ask: async (net) => { try { const user = await P.userProfile(name, net); const [mine, theirs] = await Promise.all([P.userList(me.id, net), P.userList(user.id, net)]); return { user, mine, theirs }; } catch (e) { const k = P.missingKind(e); if (k) return { gone: k }; throw e; } },
    show: (x, box) => {
      if (x.gone) { box.replaceChildren(lockPage(x.gone, name)); return; }
      const c = P.compareLists(x.mine!, x.theirs!); const them = x.user!.name;
      const fmt = (s: number) => P.fmtScore(s);
      const diff = (a: number, b: number) => { if (!a || !b) return h('span', { class: 'apc-diff' }, '—'); const d = Math.round((a - b) * 10) / 10; return h('span', { class: 'apc-diff' + (d > 0 ? ' up' : d < 0 ? ' down' : '') }, d > 0 ? `+${P.myFormat() === 'POINT_10_DECIMAL' ? d.toFixed(1) : d}` : d < 0 ? `−${P.myFormat() === 'POINT_10_DECIMAL' ? Math.abs(d).toFixed(1) : Math.abs(d)}` : '0'); };
      const head = h('div', { class: 'apc-head' }, ring(c.affinity), h('div', null, h('b', null, t('apAffinity')), h('small', null, c.affinity === null ? t('apAffinityNone') : t('apBasedOn', { n: c.shared.length }))));
      const openM = (m: P.PMedia) => navigate(`/anime/${m.id}`);
      const shared = c.shared.length ? h('table', { class: 'apl-table apc-table' }, h('thead', null, h('tr', null, h('th', { scope: 'col', class: 'ti' }, t('apColTitle')), h('th', { scope: 'col' }, t('apMe')), h('th', { scope: 'col' }, bidi(them)), h('th', { scope: 'col' }, t('apDiff')))),
        h('tbody', null, ...c.shared.map((s) => h('tr', null, h('td', { class: 'ti' }, h('button', { type: 'button', class: 'apl-open', onclick: () => openM(s.media) }, cover(s.media), bidi(s.media.title))), h('td', null, fmt(s.me)), h('td', null, fmt(s.them)), h('td', null, diff(s.me, s.them)))))) : h('p', { class: 'ap-empty' }, t('apNothingShared'));
      const add = (m: P.PMedia, b: HTMLButtonElement) => { b.disabled = true; void al.saveOrQueue(m.id, { status: 'PLANNING', progress: 0, score: 0 }).then((r) => { b.replaceChildren(icon('check')); b.setAttribute('aria-label', t('apAddedPlanning')); toast(r.sent ? t('apAddedPlanning') : t('apKeptForLater')); }, (e) => { b.disabled = false; toast(String((e as Error)?.message ?? e), 'error'); }); };
      const onlyThem = (xs: typeof c.onlyThem) => h('div', null, ...xs.map((o) => { const b = h('button', { type: 'button', class: 'btn', 'aria-label': `${t('apAdd')}: ${o.media.title}` }, icon('plus'), t('apAdd')) as HTMLButtonElement; b.onclick = () => add(o.media, b); return h('div', { class: 'apc-item' }, cover(o.media), h('button', { type: 'button', class: 'tt', onclick: () => openM(o.media) }, bidi(o.media.title)), h('b', null, fmt(o.them)), b); }));
      const onlyMe = (xs: typeof c.onlyMe) => h('div', null, ...xs.map((o) => h('div', { class: 'apc-item' }, cover(o.media), h('button', { type: 'button', class: 'tt', onclick: () => openM(o.media) }, bidi(o.media.title)), h('b', null, fmt(o.me)))));
      const col = (title: (string | HTMLElement)[], n: number, body: HTMLElement) => h('section', { class: 'apc-col' }, h('h2', null, h('span', null, ...title), h('small', null, num(n))), body);
      const themLabel = () => { const [a, b] = t('apOnlyThem').split('{name}'); return [a, bidi(them), b ?? '']; };
      if (isPc()) { box.replaceChildren(head, h('div', { class: 'apc-cols' }, col([t('apShared')], c.shared.length, shared), col(themLabel(), c.onlyThem.length, onlyThem(c.onlyThem.slice(0, 60))), col([t('apOnlyMe')], c.onlyMe.length, onlyMe(c.onlyMe.slice(0, 60))))); return; }
      let tab = 0; const body = h('div');
      const tabs = h('div', { class: 'chips filter-chips', role: 'tablist' });
      const draw = () => { tabs.replaceChildren(...([[[t('apShared')], c.shared.length], [themLabel(), c.onlyThem.length], [[t('apOnlyMe')], c.onlyMe.length]] as [(string | HTMLElement)[], number][]).map(([l, n], i) => h('button', { type: 'button', role: 'tab', class: 'chip' + (tab === i ? ' on' : ''), 'aria-selected': String(tab === i), onclick: () => { tab = i; draw(); } }, ...l.map((x) => (typeof x === 'string' ? x : x.cloneNode(true) as HTMLElement)), h('span', { class: 'apl-n' }, num(n))))); body.replaceChildren(tab === 0 ? shared : tab === 1 ? onlyThem(c.onlyThem.slice(0, 80)) : onlyMe(c.onlyMe.slice(0, 80))); };
      draw(); box.replaceChildren(head, tabs, body);
    } });
}
