// An M3U list opened (views/videoPlaylists.ts): all its channels, however many — only those near the screen are drawn
// (ui/vgrid.ts) —, a search in it, its groups, a star on each channel, «Favourites» first among the groups; and the
// favourites of every list together. (The lists and the favourites themselves: video/bigLists.ts.)
import { h, icon, iconButton, pickButton } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { vgrid, type VGridEl } from '../ui/vgrid';
import * as B from '../video/bigLists';
import type { PlItem, Playlist } from '../video/playlists';

export interface M3uDeps { pic: (x: PlItem) => HTMLElement; play: (items: PlItem[], i: number, listId: string) => Promise<void>; bar: (items: PlItem[], id: string, at: number) => HTMLElement; seen: (x: PlItem) => { f: number; done: boolean }; resumeAt: (items: PlItem[]) => number; refresh?: () => Promise<void>; /** Drawn: the place kept is taken again. */ drawn: () => void; live: () => boolean }
/** The look kept while the same list is redrawn (an item played, the list renamed). */
let kept: B.Look & { id: string } = { id: '', group: '', q: '', fav: false };
const CHIPS = 12, FAVS = '\u0000fav';

export async function m3uDetail(box: HTMLElement, p: Pick<Playlist, 'id' | 'name' | 'src'>, get: () => Promise<PlItem[] | null>, o: M3uDeps): Promise<void> {
  if (kept.id !== p.id) kept = { id: p.id, group: '', q: '', fav: false };
  box.replaceChildren(h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  let items: PlItem[] | null = null; try { items = await get(); } catch { items = null; } if (!o.live()) return;
  if (!items) {
    const b = o.refresh ? h('button', { type: 'button', class: 'btn tonal', onclick: async () => { b!.setAttribute('disabled', ''); await o.refresh!(); b!.removeAttribute('disabled'); } }, icon('refresh'), t('plRefresh')) : null;
    box.replaceChildren(h('div', { class: 'empty' }, h('div', { class: 'glyph' }, icon('list')), h('p', null, t('m3uGone')), b)); return;
  }
  const all = items; const groups = B.groupsOf(all); let favs = new Set(B.favourites().map((x) => x.url ?? '')); const favHere = () => all.some((x) => favs.has(x.url ?? ''));
  if (kept.group && !groups.some(([g]) => g === kept.group)) kept.group = ''; if (kept.fav && !favHere()) kept.fav = false;
  let shown: PlItem[] = []; let index = new Map<PlItem, number>(); let grid: VGridEl<PlItem> | null = null; const bar = h('div', { class: 'm3u-bar' }); const pick = h('div', { class: 'm3u-pick' }); const list = h('div', { class: 'm3u-list', 'data-list': p.id }); const count = h('p', { class: 'src m3u-count', 'aria-live': 'polite' });
  const star = (x: PlItem): HTMLElement => { const on = favs.has(x.url ?? ''); const b = iconButton('star', t(on ? 'm3uUnfav' : 'm3uFav'), () => { B.toggleFav(x); favs = new Set(B.favourites().map((y) => y.url ?? '')); if (kept.fav && !favHere()) kept.fav = false; const nb = star(x); b.replaceWith(nb); nb.focus({ preventScroll: true }); drawPick(); if (kept.fav) draw(); }); b.classList.add('m3u-star'); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); return b; };
  const card = (x: PlItem): HTMLElement => { const m = o.seen(x); const pc = o.pic(x); if (m.f > 0) pc.append(h('i', { class: 'video-prog', style: { width: `${m.f * 100}%` } }));
    return h('div', { class: 'video-row m3u-item' + (m.done ? ' seen' : '') }, pc, h('button', { type: 'button', class: 'plain', onclick: () => void o.play(shown, index.get(x) ?? 0, p.id) }, h('b', { dir: 'auto' }, x.name), x.group && !kept.group ? h('small', { class: 'src', dir: 'auto' }, x.group) : null), star(x)); };
  const draw = () => {
    shown = B.look(all, kept, favs); index = new Map(shown.map((x, i) => [x, i])); count.textContent = shown.length === all.length ? '' : t('m3uShown', { n: localDigits(shown.length), all: localDigits(all.length) });
    if (!shown.length) { grid = null; list.replaceChildren(h('p', { class: 'empty small' }, t('m3uNone'))); return; }
    if (grid) grid.vg?.set(shown, card); else { grid = vgrid(shown, { cls: 'm3u-grid', card, estimate: 72 }); list.replaceChildren(grid); }
  };
  const choose = (v: string) => { kept.fav = v === FAVS; kept.group = v === FAVS ? '' : v; drawPick(); draw(); };
  function drawPick(): void {
    const now = kept.fav ? FAVS : kept.group; const opts: [string, string][] = [['', t('plAllGroups')], ...(favHere() ? [[FAVS, t('m3uFavs')] as [string, string]] : []), ...groups.map(([g]): [string, string] => [g, g])];
    // (A few groups as chips; a channel list's hundred in one drop-down, «All» and «Favourites» staying one tap away.)
    const many = groups.length > CHIPS; const chips = (many ? opts.filter(([v]) => v === '' || v === FAVS) : opts);
    pick.replaceChildren(...(chips.length > 1 || many ? [h('div', { class: 'chips filter-chips pl-groups' }, ...chips.map(([v, l]) => h('button', { type: 'button', class: 'chip' + (v === now ? ' on' : ''), 'aria-pressed': String(v === now), dir: 'auto', onclick: () => choose(v) }, v === FAVS ? icon('star') : null, l)))] : []),
      ...(many ? [pickButton<string>(t('m3uGroups'), [['', t('m3uGroups')], ...groups.map(([g, n]): [string, string] => [g, `${g} · ${localDigits(n)}`])], kept.group, choose, t('close'))] : []));
  }
  let wait = 0; const input = h('input', { type: 'search', class: 'm3u-q', dir: 'auto', value: kept.q, placeholder: t('m3uSearch'), 'aria-label': t('m3uSearch'), enterkeyhint: 'search', oninput: () => { clearTimeout(wait); wait = window.setTimeout(() => { kept.q = input.value; draw(); }, 140); } }) as HTMLInputElement;
  bar.replaceChildren(o.bar(all, p.id, o.resumeAt(all))); drawPick(); box.replaceChildren(bar, ...(all.length > 12 ? [input] : []), pick, count, list); draw(); o.drawn(); requestAnimationFrame(o.drawn);
}
