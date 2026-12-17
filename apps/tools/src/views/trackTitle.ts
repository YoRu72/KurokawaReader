// A title's Trakt and Simkl card (a film's or a series' page, and an anime's): Simkl's community score; the profile's
// own rating on each service it is signed in to (1–10, or taken back); the title's Simkl list (Watching, Plan to
// watch, Completed, On hold, Dropped, or off the lists); and the title's Trakt comments — the top ones or the newest, a
// spoiler kept hidden until tapped, replies opened in place, liked, answered, written (five words or more, as Trakt
// asks) and the profile's own deleted. Shown only when the user has entered a service's own application values in
// Settings → Sync: nothing here works without them and no key is in the app. Loaded only with a title page.
import { h, icon, toast, openSheet } from '../ui/dom';
import { t, localDigits, dateLocale } from '../i18n';
import { netReason } from '../ui/netReason';
import * as X from '../sync/extra';

export interface TrackTarget { type: X.Kind; name: string; imdb?: string; mal?: number; anilist?: number; anime?: boolean }

export const statusName = (s: X.SimklStatus): string => t(`trkSt_${s}` as 'trkSt_watching');
const failed = (name: string, e: unknown) => toast(t('trkFailed', { name, why: netReason(e) }), 'error', 5000);

/** How many episodes of a title Simkl counts watched on the profile's lists (0 when not signed in there or not listed). */
export const simklWatchedCount = (by: { imdb?: string; mal?: number; anilist?: number }): Promise<number> =>
  X.simklIn() ? X.simklEntry(by).then((e) => e?.watched ?? 0, () => 0) : Promise.resolve(0);

/** The card, or null when neither service has its application values here. */
export function trackCard(o: TrackTarget): HTMLElement | null {
  const tr = X.traktReady() && !!o.imdb; const sk = X.simklReady() && !!(o.imdb || o.mal || o.anilist);
  if (!tr && !sk) return null;
  const by = { ...(o.imdb ? { imdb: o.imdb } : {}), ...(o.mal ? { mal: o.mal } : {}), ...(o.anilist ? { anilist: o.anilist } : {}) };
  const chips = h('div', { class: 'chips trk-chips' });
  const grid = h('div', { class: 'tv-act-grid trk-acts' });
  const card = h('section', { class: 'card trk-card', 'aria-label': t('trkTitle') }, h('h3', null, t('trkTitle')), chips, grid);
  // ---- Simkl's community score (needs only the client id)
  if (sk) void X.simklScore(by).then((s) => { if (s) chips.append(h('span', { class: 'chip small trk-score', title: t('trkVotes', { n: localDigits(s.votes) }) }, icon('star'), `Simkl ${localDigits(s.rating.toFixed(1))}`, h('small', null, ` · ${t('trkVotes', { n: localDigits(s.votes) })}`))); }).catch(() => undefined);
  // ---- the profile's ratings and its Simkl list
  const tRate = h('button', { type: 'button', class: 'btn tonal small trk-rate-trakt' }) as HTMLButtonElement;
  const sRate = h('button', { type: 'button', class: 'btn tonal small trk-rate-simkl' }) as HTMLButtonElement;
  const sList = h('button', { type: 'button', class: 'btn tonal small trk-status' }) as HTMLButtonElement;
  const rateLabel = (b: HTMLButtonElement, name: string, n: number | null) => { b.replaceChildren(icon('star'), h('span', { class: 'tv-act-l' }, n ? t('trkYourRating', { name, n: localDigits(n) }) : t('trkRateOn', { name }))); b.classList.toggle('on', !!n); };
  if (tr && X.traktIn()) {
    let cur: number | null = null; rateLabel(tRate, 'Trakt', null); grid.append(tRate);
    void X.traktRating(o.type, o.imdb!).then((n) => { cur = n; rateLabel(tRate, 'Trakt', n); }).catch(() => undefined);
    tRate.onclick = (ev) => rateSheet('Trakt', cur, ev, async (n) => { await X.traktRate(o.type, o.imdb!, n); cur = n; rateLabel(tRate, 'Trakt', n); });
  }
  if (sk && X.simklIn()) {
    let cur: X.TItem | null = null;
    const paint = () => { rateLabel(sRate, 'Simkl', cur?.rating ?? null); const sl = cur?.status ? t('trkOnSimkl', { s: statusName(cur.status) }) : t('trkAddSimkl');
      // (On the button the status alone — «Simkl · 9/10» beside it says whose —; the whole line for a screen reader.)
      sList.replaceChildren(icon('list'), h('span', { class: 'tv-act-l' }, cur?.status ? statusName(cur.status) : t('trkAddSimkl'))); sList.setAttribute('aria-label', sl); sList.title = sl; sList.classList.toggle('on', !!cur?.status); };
    paint(); grid.append(sList, sRate);
    void X.simklEntry(by).then((e) => { cur = e; paint(); }).catch(() => undefined);
    sRate.onclick = (ev) => rateSheet('Simkl', cur?.rating ?? null, ev, async (n) => { await X.simklRate(by, o.type, !!o.anime, n); cur = { ...(cur ?? { type: o.type, name: o.name }), ...(n === null ? { rating: undefined } : { rating: n }) }; paint(); });
    sList.onclick = (ev) => statusSheet(cur?.status ?? null, ev, async (s) => { await X.setSimklStatus(by, o.type, !!o.anime, s); cur = s ? { ...(cur ?? { type: o.type, name: o.name }), status: s } : null; paint(); });
  }
  if (!grid.childElementCount) grid.remove();
  // ---- Trakt's comments (reading needs only the client id; liking, answering and writing the sign-in)
  if (tr) card.append(commentsBox(o));
  return card;
}

/** 1–10, as both services count; the current one marked; «Take back my rating» when there is one. */
function rateSheet(name: string, cur: number | null, at: Event, save: (n: number | null) => Promise<void>): void {
  const sh = openSheet(t('trkRateSheet', { name }), t('close'), { at }); sh.el.classList.add('trk-rate-sheet');
  const go = (n: number | null) => { sh.close(); void save(n).then(() => toast(t('trkSaved', { name })), (e) => failed(name, e)); };
  sh.body.append(h('div', { class: 'trk-stars', role: 'group', 'aria-label': t('trkRateSheet', { name }) }, ...Array.from({ length: 10 }, (_, i) => i + 1).map((n) =>
    h('button', { type: 'button', class: 'btn tonal trk-star' + (n === cur ? ' on' : ''), 'aria-pressed': String(n === cur), onclick: () => go(n) }, localDigits(n)))));
  if (cur) sh.body.append(h('button', { type: 'button', class: 'dest-row danger trk-unrate', onclick: () => go(null) }, icon('trash'), h('span', { class: 'grow' }, t('trkUnrate'))));
}
function statusSheet(cur: X.SimklStatus | null, at: Event, save: (s: X.SimklStatus | null) => Promise<void>): void {
  const sh = openSheet(t('trkAddSimkl'), t('close'), { at }); sh.el.classList.add('trk-status-sheet');
  const go = (s: X.SimklStatus | null) => { sh.close(); void save(s).then(() => toast(t('trkSaved', { name: 'Simkl' })), (e) => failed('Simkl', e)); };
  for (const s of X.STATUSES) sh.body.append(h('button', { type: 'button', class: 'dest-row' + (s === cur ? ' primary' : ''), 'aria-pressed': String(s === cur), 'data-status': s, onclick: () => go(s) }, icon(s === cur ? 'check' : 'circle'), h('span', { class: 'grow' }, statusName(s))));
  if (cur) sh.body.append(h('button', { type: 'button', class: 'dest-row danger trk-unlist', onclick: () => go(null) }, icon('trash'), h('span', { class: 'grow' }, t('trkOffSimkl'))));
}

function commentsBox(o: TrackTarget): HTMLElement {
  let sort: 'likes' | 'newest' | 'oldest' = 'likes'; let page = 1; const liked = new Set<number>();
  const list = h('div', { class: 'trk-list' }); const more = h('button', { type: 'button', class: 'btn text small trk-more', onclick: () => { page++; void load(); } }, icon('chevronDown'), t('trkMore')) as HTMLButtonElement; more.hidden = true;
  const chip = (k: typeof sort, label: string) => h('button', { type: 'button', class: 'chip small' + (sort === k ? ' on' : ''), 'aria-pressed': String(sort === k), 'data-sort': k, onclick: () => { if (sort === k) return; sort = k; page = 1; drawHead(); list.replaceChildren(); void load(true); } }, label);
  const head = h('div', { class: 'chip-row trk-sort' });
  const drawHead = () => head.replaceChildren(chip('likes', t('trkTop')), chip('newest', t('trkNewest')), chip('oldest', t('trkOldest')));
  const df = new Intl.DateTimeFormat(dateLocale('data'), { day: 'numeric', month: 'short', year: 'numeric' });
  const one = (c: X.Comment, reply = false): HTMLElement => {
    const mine = !!X.myName() && c.user === X.myName();
    const text = h('p', { class: 'trk-text' + (c.spoiler ? ' trk-spoil' : ''), dir: 'auto' }, c.text);
    const reveal = c.spoiler ? h('button', { type: 'button', class: 'btn text small trk-reveal', onclick: () => { text.classList.remove('trk-spoil'); reveal!.remove(); } }, icon('eye'), t('trkSpoiler')) : null;
    const kids = h('div', { class: 'trk-replies' });
    let likes = c.likes;
    const likeBtn = X.traktIn() && !mine ? h('button', { type: 'button', class: 'btn text small trk-like', 'aria-pressed': String(liked.has(c.id)), onclick: async () => {
      const on = !liked.has(c.id);
      try { await X.likeComment(c.id, on); if (on) { liked.add(c.id); likes++; } else { liked.delete(c.id); likes = Math.max(0, likes - 1); } likeBtn!.setAttribute('aria-pressed', String(on)); likeBtn!.replaceChildren(icon('heart'), localDigits(likes)); likeBtn!.classList.toggle('on', on); } catch (e) { failed('Trakt', e); }
    } }, icon('heart'), localDigits(likes)) : h('span', { class: 'trk-likes', title: t('trkLikes', { n: localDigits(likes) }) }, icon('heart'), localDigits(likes));
    const repBtn = !reply && c.replies ? h('button', { type: 'button', class: 'btn text small trk-open-replies', 'aria-expanded': 'false', onclick: async () => {
      const open = repBtn!.getAttribute('aria-expanded') !== 'true'; repBtn!.setAttribute('aria-expanded', String(open));
      if (!open) { kids.replaceChildren(); return; }
      kids.replaceChildren(h('div', { class: 'spinner small' }));
      try { kids.replaceChildren(...(await X.replies(c.id)).map((r) => one(r, true))); } catch (e) { kids.replaceChildren(h('p', { class: 'hint' }, netReason(e))); }
    } }, icon('note'), t('trkReplies', { n: localDigits(c.replies) })) : null;
    const answer = !reply && X.traktIn() ? h('button', { type: 'button', class: 'btn text small trk-answer', onclick: () => writeSheet(c.id, (r) => { kids.append(one(r, true)); }) }, icon('undo'), t('trkReply')) : null;
    const del = mine ? h('button', { type: 'button', class: 'btn text small trk-del', onclick: async () => { try { await X.deleteComment(c.id); el.remove(); toast(t('trkDeleted')); } catch (e) { failed('Trakt', e); } } }, icon('trash'), t('trkDelete')) : null;
    const el = h('article', { class: 'trk-comment' + (reply ? ' reply' : ''), 'data-id': String(c.id) },
      h('div', { class: 'trk-meta' }, h('b', { dir: 'auto' }, c.name || c.user), c.review ? h('span', { class: 'chip small trk-review' }, t('trkReview')) : null, c.rating ? h('span', { class: 'trk-urate' }, icon('star'), localDigits(c.rating)) : null, h('small', { class: 'src' }, c.at ? df.format(new Date(c.at)) : '')),
      text, reveal, h('div', { class: 'trk-foot' }, likeBtn, repBtn, answer, del), kids);
    return el;
  };
  // (A sort chosen starts its own request even while one is out; an answer to an older one is dropped.)
  let busy = false; let seq = 0;
  const load = async (fresh = false) => {
    if (busy && !fresh) return; busy = true; more.disabled = true; const mine = ++seq;
    if (page === 1) list.replaceChildren(h('div', { class: 'spinner small' }));
    try {
      const r = await X.comments(o.type, o.imdb!, sort, page);
      if (mine !== seq) return;
      if (page === 1) list.replaceChildren();
      list.append(...r.list.map((c) => one(c)));
      if (!list.childElementCount) list.append(h('p', { class: 'hint trk-none' }, t('trkNone')));
      more.hidden = !r.more;
    } catch (e) { if (mine !== seq) return; if (page === 1) list.replaceChildren(h('p', { class: 'hint' }, netReason(e))); else page--; }
    finally { if (mine === seq) { busy = false; more.disabled = false; } }
  };
  const writeSheet = (parent: number | null, done: (c: X.Comment) => void) => {
    const sh = openSheet(parent ? t('trkReply') : t('trkWrite'), t('close')); sh.el.classList.add('trk-write');
    const ta = h('textarea', { class: 'trk-input', dir: 'auto', rows: '5', maxlength: '5000', 'aria-label': parent ? t('trkReply') : t('trkWrite') }) as HTMLTextAreaElement;
    const sp = h('input', { type: 'checkbox', role: 'switch', class: 'trk-spoiler-sw' }) as HTMLInputElement;
    const note = h('p', { class: 'hint trk-five' }, t('trkFive'));
    const post = h('button', { type: 'button', class: 'btn primary trk-post', disabled: true, onclick: async () => {
      post.disabled = true;
      try { const c = parent ? await X.postReply(parent, ta.value.trim(), sp.checked) : await X.postComment(o.type, o.imdb!, ta.value.trim(), sp.checked); sh.close(); toast(t('trkPosted')); if (c) done({ ...c, user: c.user || X.myName(), name: c.name || X.myName() }); }
      catch (e) { post.disabled = false; failed('Trakt', e); }
    } }, icon('arrowRight'), t('trkPost')) as HTMLButtonElement;
    ta.addEventListener('input', () => { post.disabled = X.words(ta.value) < 5; });
    sh.body.append(ta, note, h('label', { class: 'row switch-row trk-spoiler-row' }, h('span', null, t('trkSpoilerSw')), sp));
    sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => sh.close() }, t('cancel')), post);
    setTimeout(() => ta.focus(), 50);
  };
  drawHead();
  const write = X.traktIn() ? h('button', { type: 'button', class: 'btn tonal small trk-write-btn', onclick: () => writeSheet(null, (c) => { list.querySelector('.trk-none')?.remove(); list.prepend(one(c)); }) }, icon('pencil'), t('trkWrite')) : null;
  const box = h('div', { class: 'trk-comments' }, h('div', { class: 'card-head' }, h('h4', null, t('trkComments')), write), head, list, more);
  // (Asked only when the card comes on screen: a title page opened and left never reaches Trakt.)
  const io = typeof IntersectionObserver === 'function' ? new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io?.disconnect(); void load(); } }, { rootMargin: '400px' }) : null;
  if (io) io.observe(box); else void load();
  return box;
}
