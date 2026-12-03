// The pick list of what links hold, shared by the 🔗 sheet: for each link, its post's own media under «This post»,
// the quoted post's under «Quoted post» (marked), the replies' collapsed under «From replies» with their count, never
// ticked at first. Each item: its picture, its kind, its size or length when known, a tick; a video with several
// qualities offers them (the best chosen). A computer shows tiles in a grid; a phone, rows in a list.
import { h, icon, pickButton } from '../ui/dom';
import { t, localDigits, getLang, countNum, formatBytes } from '../i18n';
import type { LinkMedia, LinkPost, LinkVariant, LinkError } from './types';
import { groupByRole, preselected } from './order';
import { failKey } from './resolve';

export interface Picked { m: LinkMedia; post: LinkPost; variant?: LinkVariant }
const num = (n: number) => (getLang() === 'ar' ? countNum(n) : localDigits(n));
const dur = (s?: number) => { const d = Math.round(s ?? 0); return d ? `${Math.floor(d / 60)}:${String(d % 60).padStart(2, '0')}` : ''; };
/** What an item's caption says when known: «1920×1080», «1080p · 0:12», «2.1 MB». */
export const metaLine = (m: LinkMedia, v?: LinkVariant): string => [m.kind === 'image' ? (m.width && m.height ? `${m.width}×${m.height}` : '') : (v?.height ?? m.height) ? `${v?.height ?? m.height}p` : '', dur(m.duration), m.size ? formatBytes(m.size) : ''].filter(Boolean).join(' · ');

export interface LinkList {
  el: HTMLElement;
  /** A link being read: a row with its address, gone once `addPost` or `addFail` names it. */
  loading(link: string): void;
  addPost(post: LinkPost, asked?: string): void;
  addFail(link: string, e: LinkError, extra?: HTMLElement): void;
  picks(): Picked[];
  all(): Picked[];
  setAll(on: boolean): void;
  onChange(fn: () => void): void;
}

export function linkList(): LinkList {
  const el = h('div', { class: 'lk-list' });
  const items: { p: Picked; on: boolean; btn: HTMLButtonElement }[] = []; const boxes = new Map<string, HTMLElement>(); let changed = () => {};
  const paint = (x: typeof items[number]) => { x.btn.setAttribute('aria-pressed', String(x.on)); x.btn.classList.toggle('on', x.on); };
  const box = (link: string) => { let b = boxes.get(link); if (!b) { b = h('section', { class: 'lk-post', 'data-link': link }); boxes.set(link, b); el.append(b); } return b; };
  const item = (m: LinkMedia, post: LinkPost): HTMLElement => {
    const p: Picked = { m, post, variant: m.variants?.[0] }; const x = { p, on: preselected(m), btn: null as unknown as HTMLButtonElement };
    const meta = h('span', { class: 'lk-meta', dir: 'ltr' }, metaLine(m, p.variant));
    const glyph = () => icon(m.kind === 'image' ? 'images' : 'film');
    const thumb = m.thumb || m.kind === 'image' ? h('img', { class: 'lk-thumb', src: m.thumb || m.href, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e: Event) => { const g = glyph(); g.setAttribute('class', 'lk-thumb'); (e.target as HTMLElement).replaceWith(g); } }) : (() => { const g = glyph(); g.setAttribute('class', 'lk-thumb'); return g; })();
    const label = m.text || m.name || '';
    x.btn = h('button', { type: 'button', class: 'lk-pick', 'data-role': m.role, 'data-kind': m.kind, title: label, 'aria-label': [label, m.kind === 'image' ? t('lkKindPicture') : m.kind === 'gif' ? 'GIF' : t('videoKind')].filter(Boolean).join(' — '), onclick: () => { x.on = !x.on; paint(x); changed(); } },
      thumb,
      h('span', { class: 'lk-cap' }, h('span', { class: 'lk-kind' }, icon(m.kind === 'video' ? 'play' : 'images'), h('span', null, m.kind === 'gif' ? 'GIF' : m.kind === 'video' ? t('videoKind') : t('lkKindPicture'))), meta,
        m.role !== 'main' && m.author ? h('bdi', { class: 'lk-who', dir: 'auto' }, m.author) : null),
      h('span', { class: 'lk-tick', 'aria-hidden': 'true' }, icon('check'))) as HTMLButtonElement;
    items.push(x); paint(x);
    const vs = m.variants ?? [];
    const q = vs.length > 1 ? pickButton(t('lkQuality'), vs.map((v, i) => [String(i), v.label || (v.height ? `${v.height}p` : `${i + 1}`)] as [string, string]), '0', (v) => { p.variant = vs[+v]; meta.textContent = metaLine(m, p.variant); }, t('close')) : null;
    q?.classList.add('lk-quality');
    return h('div', { class: 'lk-item' }, x.btn, q);
  };
  const group = (cls: string, head: HTMLElement | null, ms: LinkMedia[], post: LinkPost) => h('div', { class: `lk-group ${cls}` }, head, h('div', { class: 'lk-items' }, ...ms.map((m) => item(m, post))));
  return {
    el,
    loading(link) { box(link).replaceChildren(h('div', { class: 'lk-loading src' }, h('span', { class: 'lk-dot', 'aria-hidden': 'true' }), h('bdi', { dir: 'ltr', class: 'lk-addr' }, link), h('span', null, t('lkFetching')))); },
    addPost(post, asked) {
      const b = box(asked ?? post.link); const g = groupByRole(post.media);
      const head = h('div', { class: 'lk-head' }, icon('link'), h('div', { class: 'grow' }, h('b', { dir: 'auto' }, post.author || post.link), post.text ? h('small', { class: 'src', dir: 'auto' }, post.text) : null));
      const replies = g.reply.length ? h('details', { class: 'lk-group lk-replies' }, h('summary', { class: 'lk-sum' }, icon('chevronDown'), h('span', null, t('lkReplies', { n: num(g.reply.length) }))), h('div', { class: 'lk-items' }, ...g.reply.map((m) => item(m, post)))) : null;
      b.replaceChildren(head,
        ...(g.main.length ? [group('lk-main', h('h4', { class: 'lk-gh' }, t('lkMain')), g.main, post)] : []),
        ...(g.quoted.length ? [group('lk-quoted', h('h4', { class: 'lk-gh' }, icon('link'), ' ', t('lkQuoted')), g.quoted, post)] : []),
        ...(replies ? [replies] : []));
      changed();
    },
    addFail(link, e, extra) {
      const details = `${link}\n${e.kind}${e.detail ? `\n${e.detail}` : ''}`;
      box(link).replaceChildren(h('div', { class: 'lk-fail', role: 'status' }, icon(e.kind === 'needsAddon' ? 'puzzle' : 'alert'), h('div', { class: 'grow' }, h('b', null, t(failKey(e.kind) as 'lkFailEmpty')), h('small', { class: 'src lk-addr', dir: 'ltr' }, link)),
        h('div', { class: 'lk-fail-acts' }, extra ?? null, h('button', { type: 'button', class: 'btn text small lk-copy', onclick: () => void navigator.clipboard?.writeText(details).then(() => import('../ui/dom').then((D) => D.toast(t('copied')))).catch(() => undefined) }, icon('copy'), t('lkCopyDetails')))));
    },
    picks: () => items.filter((x) => x.on && x.btn.isConnected).map((x) => x.p),
    all: () => items.filter((x) => x.btn.isConnected).map((x) => x.p),
    setAll(on) { for (const x of items) { x.on = on; paint(x); } changed(); },
    onChange(fn) { changed = fn; },
  };
}
