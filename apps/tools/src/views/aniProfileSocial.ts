// A profile's activity (a composer on one's own page; This user / Following / Global; likes, replies, spoilers hidden
// until tapped), its following and followers, its reviews (read here, opened on AniList), and Find a user (a page on a
// phone, a dialog on a computer, with the users viewed lately).
import { h, icon, openSheet, toast, debounce } from '../ui/dom';
import { t } from '../i18n';
import { navigate } from '../router';
import { openExternal } from '../native';
import * as al from '../anilist';
import * as P from '../anime/alProfile';
import { keep, cached, stale } from '../anime/listCache';
import { netLoad, failBlock } from './animeNet';
import { cover, ava, bidi, ago, num, ic, isPc, styles, type Ctx } from './aniProfileUi';
import { actLine, pageTop } from './aniProfile';

const toUser = (name: string) => navigate(`/anime?tab=user&q=${encodeURIComponent(name)}`);
const errText = (e: unknown) => (al.maybeSent(e) ? t('apMaybeSent') : String((e as Error)?.message ?? e));

/* ---------------------------------------------------------------- activity */
/** A post's words with its spoilers hidden behind a tap. */
function postText(text: string): HTMLElement {
  return h('div', { class: 'apa-text', dir: 'auto' }, ...P.spoilerParts(text).map((p) => {
    if (!p.spoiler) return h('span', null, p.text);
    const b = h('button', { type: 'button', class: 'apa-spoiler', 'aria-expanded': 'false', onclick: () => { b.classList.add('open'); b.setAttribute('aria-expanded', 'true'); b.replaceChildren(h('span', { dir: 'auto' }, p.text)); } }, icon('eyeOff'), t('apSpoiler'));
    return b;
  }));
}
function likeBtn(n: number, on: boolean, toggle: (on: boolean) => Promise<boolean>): HTMLButtonElement {
  const b = h('button', { type: 'button', class: 'apa-btn apa-like' }) as HTMLButtonElement; let cnt = n, liked = on;
  const set = () => { b.setAttribute('aria-pressed', String(liked)); b.setAttribute('aria-label', `${t('apLike')}, ${t('apLikesN', { n: cnt })}`); b.replaceChildren(icon('heart'), num(cnt)); };
  set(); b.onclick = () => { liked = !liked; cnt += liked ? 1 : -1; set(); void toggle(liked).then((ok) => { if (!ok) { liked = !liked; cnt += liked ? 1 : -1; set(); } }); };
  return b;
}
const like = (o: P.Op) => P.change(o).then((r) => { if (!r.sent) toast(t('apKeptForLater')); return true; }, (e) => { toast(errText(e), 'error'); return false; });
export function activityCard(a: P.PActivity, opts: { onUser?: boolean } = {}): HTMLElement {
  const who = h('button', { type: 'button', class: 'apa-who', onclick: () => toUser(a.user.name) }, h('b', null, bidi(a.user.name)));
  const head = a.kind === 'list'
    ? h('div', { class: 'apa-head' }, h('button', { type: 'button', 'aria-label': a.media?.title ?? '', onclick: () => a.media && navigate(`/anime/${a.media.id}`) }, cover(a.media)), h('div', null, h('p', null, who, ' ', ...actLine(a)), h('small', { class: 'ap-time' }, ago(a.createdAt))))
    : h('div', { class: 'apa-head' }, ava(a.user), h('div', null, h('p', null, who), h('small', { class: 'ap-time' }, ago(a.createdAt))));
  const replies = h('div', { class: 'apa-replies', hidden: !a.replies.length });
  const drawReplies = () => { replies.hidden = !a.replies.length; replies.replaceChildren(...a.replies.map((r) => h('div', { class: 'apa-reply' }, ava(r.user), h('div', null, h('button', { type: 'button', class: 'apa-who', onclick: () => toUser(r.user.name) }, h('b', null, bidi(r.user.name))), ' ', h('small', { class: 'ap-time' }, ago(r.createdAt)), postText(r.text)), likeBtn(r.likes, r.liked, (on) => like({ k: 'like', id: r.id, reply: true, on })))) ); };
  drawReplies();
  const count = h('span', { class: 'apa-btn', 'aria-label': t('apRepliesN', { n: a.replyCount }) }, ic('reply'), num(a.replyCount));
  let writer: HTMLElement | null = null;
  const reply = h('button', { type: 'button', class: 'apa-btn', 'aria-expanded': 'false', onclick: () => {
    if (writer) { writer.remove(); writer = null; reply.setAttribute('aria-expanded', 'false'); return; }
    const inp = h('input', { type: 'text', dir: 'auto', placeholder: t('apWriteReply'), 'aria-label': t('apWriteReply') }) as HTMLInputElement;
    const send = () => { const text = inp.value.trim(); if (!text) return; const tag = `${a.id}-${Date.now()}`; inp.value = ''; a.replies.push({ id: -Date.now(), text, createdAt: Date.now() / 1000, likes: 0, liked: false, user: { id: al.user()?.id ?? 0, name: al.user()?.name ?? '' } }); a.replyCount++; count.replaceChildren(ic('reply'), num(a.replyCount)); drawReplies();
      void P.change({ k: 'reply', activityId: a.id, text, tag }).then((r) => { if (!r.sent) toast(t('apKeptForLater')); }, (e) => toast(errText(e), 'error', 6000)); };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') send(); });
    writer = h('div', { class: 'apa-write' }, inp, h('button', { type: 'button', class: 'btn ap-follow', onclick: send }, ic('send'), t('apSend')));
    card.append(writer); reply.setAttribute('aria-expanded', 'true'); inp.focus();
  } }, t('apReply'));
  const lk = likeBtn(a.likes, a.liked, (on) => like({ k: 'like', id: a.id, on }));
  // (A list update: one line with its like at the end; its replies, if any, under it. A post: the whole bar.)
  const compact = a.kind === 'list' && !a.replyCount;
  if (compact) head.append(lk);
  const bar = compact ? null : h('div', { class: 'apa-bar' }, lk, count, h('span', { class: 'sp' }), al.linked() ? reply : null);
  const card = h('article', { class: 'apa-card' + (compact ? ' compact' : '') }, head, a.kind === 'text' ? postText(a.text ?? '') : null, bar, replies);
  void opts;
  return card;
}
export function activitySection(c: Ctx, host: HTMLElement): void {
  const u = c.user; let scope: P.Scope = 'user';
  const feed = h('div', { class: 'apa-feed' });
  const scopes = h('div', { class: 'apa-scopes', role: 'group' });
  const drawScopes = () => scopes.replaceChildren(...(['user', 'following', 'global'] as P.Scope[]).filter((s) => s !== 'following' || al.linked()).map((s) => h('button', { type: 'button', class: 'chip' + (s === scope ? ' on' : ''), 'aria-pressed': String(s === scope), onclick: () => { scope = s; drawScopes(); load(); } }, t(({ user: 'apScopeUser', following: 'apScopeFollowing', global: 'apScopeGlobal' } as const)[s]))));
  let page = 1;
  const load = () => {
    page = 1; const key = P.actKey(u.id, scope); const sc = scope;
    netLoad<{ items: P.PActivity[]; hasNext: boolean }>({ host: feed, signal: c.signal, key, live: () => scope === sc, ask: (net) => P.activity(u.id, sc, 1, net), show: (v, box) => {
      const more = h('button', { type: 'button', class: 'btn apa-more', hidden: !v.hasNext, onclick: () => { more.setAttribute('disabled', ''); void P.activity(u.id, sc, page + 1, { prio: 1 }).then((n) => { page++; more.before(...n.items.map((a) => activityCard(a))); more.hidden = !n.hasNext; more.removeAttribute('disabled'); }, (e) => { more.removeAttribute('disabled'); toast(errText(e), 'error'); }); } }, t('apLoadMore'));
      box.replaceChildren(...(v.items.length ? v.items.map((a) => activityCard(a)) : [h('p', { class: 'ap-empty' }, t('apNoActivity'))]), more);
    } });
  };
  // (Posted — or kept to send —: shown at the top at once; the feed asked again behind it.)
  const compose = c.me ? composer((text) => { scope = 'user'; drawScopes(); const me = al.user(); const a: P.PActivity = { id: -Date.now(), kind: 'text', createdAt: Date.now() / 1000, likes: 0, liked: false, replyCount: 0, replies: [], user: { id: me?.id ?? 0, name: me?.name ?? '', avatar: me?.avatar }, text };
    const k = P.actKey(u.id, 'user'); const had = cached<{ items: P.PActivity[]; hasNext: boolean }>(k); if (had) keep(k, { ...had.v, items: [a, ...had.v.items] }); stale(k); load(); }) : null;
  drawScopes(); load();
  const side = c.pc && u.favs.anime.length ? h('aside', { class: 'apa-side' }, h('div', { class: 'ap-block-h' }, h('h2', null, t('apFavourites')), h('button', { type: 'button', class: 'see', onclick: () => c.go('favourites') }, t('apSeeAll'))), h('div', { class: 'ap-strip' }, ...u.favs.anime.slice(0, 6).map((m) => h('button', { type: 'button', 'aria-label': m.name, onclick: () => navigate(`/anime/${m.id}`) }, cover(m))))) : null;
  host.replaceChildren(h('div', { class: 'apa-layout' }, h('div', null, compose, scopes, feed), side));
}
/** Write a post (one's own page): sent now, or kept and sent later — never twice. */
function composer(posted: (text: string) => void): HTMLElement {
  const me = al.user();
  const ta = h('textarea', { dir: 'auto', placeholder: t('apWritePost'), 'aria-label': t('apWritePost'), rows: 1 }) as HTMLTextAreaElement;
  const btn = h('button', { type: 'button', class: 'btn ap-follow', onclick: () => { const text = ta.value.trim(); if (!text) { ta.focus(); return; } btn.setAttribute('disabled', '');
    void P.change({ k: 'post', text, tag: String(Date.now()) }).then((r) => { ta.value = ''; toast(r.sent ? t('apPosted') : t('apKeptForLater')); posted(text); }, (e) => toast(errText(e), 'error', 6000)).finally(() => btn.removeAttribute('disabled')); } }, ic('send'), t('apPost'));
  return h('div', { class: 'apa-compose' }, ava(me ? { name: me.name, avatar: me.avatar } : null), ta, btn);
}

/* ---------------------------------------------------------------- following / followers */
export function followBtnFor(x: P.PSocialUser, changed?: (x: P.PSocialUser) => void): HTMLElement | null {
  if (!al.linked() || x.id === al.user()?.id) return null;
  const b = h('button', { type: 'button', class: 'btn ap-follow', 'data-uid': String(x.id) }) as HTMLButtonElement & { sync?: () => void };
  const set = () => { b.classList.toggle('on', x.isFollowing); b.setAttribute('aria-pressed', String(x.isFollowing)); b.textContent = x.isFollowing ? t('apFollowing') : t('apFollow'); b.setAttribute('aria-label', `${x.isFollowing ? t('apFollowing') : t('apFollow')}: ${x.name}`); };
  // (sync: the same person's button in the other list — Following and Followers — set again from the shared record.)
  b.sync = set;
  set(); b.onclick = () => { x.isFollowing = !x.isFollowing; set(); changed?.(x); void P.change({ k: 'follow', userId: x.id, on: x.isFollowing }).then((r) => { if (!r.sent) toast(t('apKeptForLater')); }, (e) => { x.isFollowing = !x.isFollowing; set(); changed?.(x); toast(errText(e), 'error'); }); };
  return b;
}
export function userRow(x: P.PSocialUser, end: HTMLElement | null = null, go?: () => void): HTMLElement {
  return h('div', { class: 'ap-user-row' }, h('button', { type: 'button', class: 'ap-user-open', style: { display: 'flex', alignItems: 'center', gap: '12px', flex: '1', minWidth: '0', textAlign: 'start' }, onclick: () => { go?.(); toUser(x.name); } }, ava(x), h('span', { class: 'who' }, h('b', { dir: 'auto' }, bidi(x.name)), x.isFollower && x.id !== al.user()?.id ? h('span', { class: 'ap-badge follows' }, t('apFollowsYou')) : null, h('small', null, t('apNTitles', { n: num(x.count) })))), end ?? icon('chevronRight'));
}
export function socialSection(c: Ctx, host: HTMLElement): void {
  const u = c.user; let tab: 'following' | 'followers' = c.sub === 'followers' ? 'followers' : 'following';
  const box = h('div');
  host.replaceChildren(box);
  netLoad<P.PSocial>({ host: box, signal: c.signal, key: P.socKey(u.id), ask: (net) => P.social(u.id, net), show: (s, b) => {
    // (One record per person: someone in both lists is the same object, so a follow in one list shows in the other.)
    const byId = new Map(s.following.map((x) => [x.id, x] as const));
    s.followers = s.followers.map((x) => { const f = byId.get(x.id); if (!f) return x; f.isFollower = f.isFollower || x.isFollower; return f; });
    // (One's own page: whom one follows is this very list — someone followed is added to it, the count follows.)
    let folCol: HTMLElement | null = null; // (a computer: the Following column, drawn again when someone joins it)
    const changed = (x: P.PSocialUser) => {
      if (c.me) {
        const had = s.following.includes(x);
        if (x.isFollowing && !had) { const i = s.following.findIndex((y) => y.name.localeCompare(x.name, undefined, { sensitivity: 'base' }) > 0); s.following.splice(i < 0 ? s.following.length : i, 0, x); folCol?.replaceChildren(h('h2', null, t('apFollowing')), list(s.following)); }
        s.nFollowing = Math.max(0, s.nFollowing + (x.isFollowing ? 1 : -1));
      }
      for (const o of b.querySelectorAll<HTMLElement & { sync?: () => void }>(`.ap-follow[data-uid="${x.id}"]`)) o.sync?.();
      for (const n of b.querySelectorAll<HTMLElement>('[data-n=following]')) n.textContent = num(s.nFollowing);
      keep(P.socKey(u.id), s);
    };
    const list = (xs: P.PSocialUser[]) => (xs.length ? h('div', { role: 'list' }, ...xs.map((x) => { const r = userRow(x, followBtnFor(x, changed)); r.setAttribute('role', 'listitem'); return r; })) : h('p', { class: 'ap-empty' }, t('apNoUsers')));
    const n = (k: string, v: number) => h('span', { class: 'apl-n', 'data-n': k }, num(v));
    if (c.pc) { b.replaceChildren(h('div', { class: 'aps-tabs', 'aria-hidden': 'true' }, h('span', { class: 'chip on' }, t('apFollowing'), n('following', s.nFollowing)), h('span', { class: 'chip' }, t('apFollowers'), n('followers', s.nFollowers))), h('div', { class: 'ap-soc-cols' }, (folCol = h('section', null, h('h2', null, t('apFollowing')), list(s.following))), h('section', null, h('h2', null, t('apFollowers')), list(s.followers)))); return; }
    const draw = () => b.replaceChildren(h('div', { class: 'aps-tabs', role: 'tablist' }, ...([['following', t('apFollowing'), s.nFollowing], ['followers', t('apFollowers'), s.nFollowers]] as const).map(([k, l, v]) => h('button', { type: 'button', role: 'tab', class: 'chip' + (tab === k ? ' on' : ''), 'aria-selected': String(tab === k), onclick: () => { tab = k; draw(); } }, l, n(k, v)))), list(tab === 'following' ? s.following : s.followers));
    draw();
  } });
}

/* ---------------------------------------------------------------- reviews */
export function reviewsSection(c: Ctx, host: HTMLElement): void {
  const box = h('div'); host.replaceChildren(box);
  netLoad<P.PReview[]>({ host: box, signal: c.signal, key: P.revKey(c.user.id), ask: (net) => P.reviews(c.user.id, net), show: (rs, b) => b.replaceChildren(...(rs.length ? rs.map((r) => h('button', { type: 'button', class: 'apr-row', onclick: () => void openExternal(r.url) }, cover(r.media), h('div', null, h('b', null, bidi(r.media.title)), h('p', { dir: 'auto' }, r.summary), h('small', { class: 'ap-time' }, `${ago(r.createdAt)} · ${t('apReviewRated', { n: r.rating, m: r.ratingAmount })}`)), h('span', { class: 'apr-score' }, num(r.score)), icon('external'))) : [h('p', { class: 'ap-empty' }, t('apNoReviews'))])) });
}

/* ---------------------------------------------------------------- find a user */
const RECENT = 'kt.al.recentUsers';
const recentUsers = (): P.PSocialUser[] => { try { return JSON.parse(localStorage.getItem(RECENT) ?? '[]') as P.PSocialUser[]; } catch { return []; } };
function finder(done?: () => void): HTMLElement {
  const inp = h('input', { type: 'search', dir: 'auto', placeholder: t('apSearchUsers'), 'aria-label': t('apSearchUsers'), autocomplete: 'off' }) as HTMLInputElement;
  const out = h('div', { 'aria-live': 'polite' }); let n = 0;
  const recent = () => { const r = recentUsers(); return r.length ? [h('div', { class: 'apu-h' }, h('span', null, t('apRecent')), h('button', { type: 'button', onclick: () => { localStorage.removeItem(RECENT); draw(); } }, t('apClear'))), ...r.map((x) => userRow(x, null, done))] : []; };
  const draw = (res?: P.PSocialUser[] | null, e?: unknown) => out.replaceChildren(...(res === undefined ? [] : e ? [failBlock(e, () => go())] : [h('div', { class: 'apu-h' }, h('span', null, t('apResults'))), ...(res!.length ? res!.map((x) => userRow(x, null, done)) : [h('p', { class: 'ap-empty' }, t('apNoResults'))])]), ...recent());
  const go = debounce(() => { const q = inp.value.trim(); const my = ++n; if (q.length < 1) { draw(); return; } void P.findUsers(q, { prio: 0 }).then((r) => { if (my === n) draw(r); }, (e) => { if (my === n) draw(null, e); }); }, 300);
  inp.addEventListener('input', go);
  draw(); queueMicrotask(() => inp.focus());
  return h('div', { class: 'apu' }, h('label', { class: 'apu-search' }, icon('search'), inp), out);
}
export function findUserDialog(): void { styles(); const sh = openSheet(t('apFindUser'), t('close')); sh.el.classList.add('ap-find'); sh.body.append(finder(() => sh.close())); }
export async function findUserPage(v: HTMLElement): Promise<void> {
  if (isPc()) v.classList.add('ap-pc');
  v.append(pageTop(t('apFindUser')), h('div', { class: 'body' }, h('div', { class: 'ap-page' }, finder())));
}
