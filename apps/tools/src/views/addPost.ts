// A post's photos and videos read in the Add sheet itself, as soon as its link is there («auto-grab»): an X post,
// Bluesky, Reddit, a Telegram message — read by the app's own reader, at full quality —, or a gallery the computer's
// gallery-dl knows. Each with its picture, its kind and a tick, all ticked at first; «Download» adds the ones ticked.
// A post with nothing to list leaves the sheet as it was (the Video add-on's panel, «Show them»).
import { h, icon } from '../ui/dom';
import { t, localDigits, getLang, countNum } from '../i18n';

export interface PostPick { href: string; text?: string; name?: string; viaVideo?: boolean }
interface Item extends PostPick { thumb?: string; kind: 'image' | 'video' | 'gif'; from?: 'quote' | 'reply'; width?: number; height?: number; duration?: number }
/** What a tile says of its item when known: «1080p», «0:09». */
export const tileMeta = (x: { kind: string; width?: number; height?: number; duration?: number }): string => { const d = Math.round(x.duration ?? 0); return [!x.height ? '' : x.kind !== 'image' ? `${x.height}p` : x.width ? `${x.width}×${x.height}` : '', d ? `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}` : ''].filter(Boolean).join(' · '); };

export interface PostPanel {
  el: HTMLElement;
  /** Reads the link's post (a later link replaces an earlier one); true when it had something to list. */
  read(u: string | null): Promise<boolean>;
  /** The ticked ones, or null when there is no post here. */
  picks(): PostPick[] | null;
  /** A note the reader left (it could not read the post) put away: what followed — yt-dlp — read it. */
  quiet(): void;
}

/** `onChooser`: the post's videos offered to the Video add-on's chooser (their qualities), only when asked. */
export function postPanel(onChange: () => void, onChooser?: () => void): PostPanel {
  const el = h('div', { class: 'post-panel', hidden: true });
  let items: Item[] = []; const on = new Set<number>(); let token = 0; let shown = false;
  const count = h('span', { class: 'post-count' });
  const all = h('button', { type: 'button', class: 'btn text small', onclick: () => { if (on.size === items.length) on.clear(); else items.forEach((_, i) => on.add(i)); paint(); } }) as HTMLButtonElement;
  const grid = h('div', { class: 'post-grid' });
  const paint = () => {
    count.textContent = t('postPicked', { n: localDigits(on.size), total: localDigits(items.length) });
    all.textContent = on.size === items.length ? t('postSelectNone') : t('postSelectAll'); all.hidden = items.length < 2;
    el.querySelectorAll<HTMLElement>('.post-tile').forEach((x, i) => { x.classList.toggle('on', on.has(i)); x.setAttribute('aria-pressed', String(on.has(i))); });
    onChange();
  };
  const tile = (x: Item, i: number) => h('button', { type: 'button', class: 'post-tile', title: x.text || x.name || '', onclick: () => { if (on.has(i)) on.delete(i); else on.add(i); paint(); } },
    x.thumb || x.kind === 'image' ? h('img', { src: x.thumb || x.href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).replaceWith(icon(x.kind === 'image' ? 'image' : 'film')); } }) : icon('film'),
    // (One pill at the bottom: the kind's glyph, then the size and length when known, else the kind's word. Two pills did not fit a tile.)
    x.kind !== 'image' || tileMeta(x) ? h('span', { class: 'post-kind' },
      x.kind !== 'image' ? icon(x.kind === 'gif' ? 'images' : 'play') : null,
      x.kind === 'gif' ? 'GIF' : (x.kind === 'video' && !tileMeta(x) ? t('videoKind') : null),
      tileMeta(x) ? h('span', { class: 'post-meta', dir: 'ltr' }, tileMeta(x)) : null) : null,
    h('span', { class: 'post-tick' }, icon('check')));
  const quoteGrid = h('div', { class: 'post-grid' });
  const show = (title: string, list0: Item[]) => {
    // (The post's own media first; the quoted post's after, in a group of their own.)
    // (Then the replies' media: collapsed under «From replies» with their count, never ticked at first.)
    const own = list0.filter((x) => !x.from); const quoted = list0.filter((x) => x.from === 'quote'); const replies = list0.filter((x) => x.from === 'reply'); const list = [...own, ...quoted, ...replies];
    items = list; on.clear(); list.forEach((x, i) => { if (x.from !== 'reply') on.add(i); }); shown = list.length > 0;
    el.hidden = !shown; if (!shown) { el.replaceChildren(); onChange(); return; }
    grid.replaceChildren(...own.map((x, i) => tile(x, i))); quoteGrid.replaceChildren(...quoted.map((x, i) => tile(x, own.length + i)));
    const replyGrid = h('div', { class: 'post-grid' }, ...replies.map((x, i) => tile(x, own.length + quoted.length + i)));
    const videos = list.some((x) => x.kind !== 'image');
    el.replaceChildren(h('div', { class: 'post-head' }, icon('images'), h('div', { class: 'grow' }, h('b', null, t('postFromThis')), title ? h('small', { dir: 'auto' }, title) : null), all), ...(own.length ? [grid] : []),
      ...(quoted.length ? [h('p', { class: 'post-quote-head small' }, icon('link'), ' ', t('postFromQuote')), quoteGrid] : []),
      ...(replies.length ? [h('details', { class: 'post-replies lk-replies' }, h('summary', { class: 'lk-sum' }, icon('chevronDown'), h('span', null, t('lkReplies', { n: getLang() === 'ar' ? countNum(replies.length) : localDigits(replies.length) }))), replyGrid)] : []),
      h('div', { class: 'post-foot' }, h('span', { class: 'hint grow' }, count), videos && onChooser ? h('button', { type: 'button', class: 'btn tonal small post-chooser', onclick: (e: Event) => { (e.currentTarget as HTMLButtonElement).hidden = true; onChooser(); } }, icon('hq'), t('postChooseQuality')) : null));
    paint();
  };
  // (What the reader could not do, said in one line — not a panel that silently goes away while yt-dlp's raw text shows elsewhere.)
  const note = (key: string, kind: 'info' | 'alert') => { el.hidden = false; el.replaceChildren(h('p', { class: 'post-state src small' + (kind === 'alert' ? ' danger' : ''), dir: 'auto' }, icon(kind === 'alert' ? 'alert' : 'info'), ' ', t(key as 'postStateDown'))); onChange(); };
  const read = async (u: string | null): Promise<boolean> => {
    const my = ++token; items = []; on.clear(); shown = false; el.hidden = true; el.replaceChildren(); onChange();
    if (!u) return false;
    const G = await import('../downloads/galleries'); const R = await import('../links/resolve');
    // (A post a link family reads — its media with their roles: the post, a quoted post, the replies.)
    const social = await R.readsAsPost(u); const gal = !social && G.galleryOf(u);
    if (!social && !gal) return false;
    el.hidden = false; el.replaceChildren(h('div', { class: 'post-head loading' }, h('span', { class: 'spinner small' }), h('span', null, t('grabSocial'))));
    try {
      let title = ''; let list: Item[] = [];
      if (social) { const p = await R.resolveLink(u); title = [p.author, p.text].filter(Boolean).join(' · '); list = p.media.map((x) => ({ href: x.href, text: x.text, name: x.name, thumb: x.thumb, kind: x.kind, viaVideo: x.viaVideo, from: x.role === 'quoted' ? 'quote' : x.role === 'reply' ? 'reply' : undefined, width: x.width, height: x.height, duration: x.duration })); }
      else { const g = await G.gallery(u); title = g.title; list = g.items.map((x) => ({ href: x.href, text: x.text, name: x.name, thumb: x.thumb, kind: x.kind === 'image' ? 'image' : 'video' })); }
      if (my !== token) return false;
      if (!list.length) { note('postStateEmpty', 'info'); return false; }
      show(title, list); return true;
    } catch (e) {
      if (my !== token) return false;
      const kind = (e as { kind?: string }).kind;
      if (kind === 'empty') { note('postStateEmpty', 'info'); return false; }
      note(kind === 'notFound' ? 'postStateNotFound' : kind === 'private' || kind === 'signin' || kind === 'refused' ? 'postStatePrivate' : kind === 'sensitive' ? 'postStateSensitive' : 'postStateDown', kind === 'down' || kind === 'network' || !kind ? 'info' : 'alert');
      return false;
    }
  };
  return { el, read, picks: () => (shown ? items.filter((_, i) => on.has(i)) : null), quiet: () => { if (!shown) { el.hidden = true; el.replaceChildren(); } } };
}
