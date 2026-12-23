// Shorts (another player's Shorts): the library's upright videos — and short level clips when asked — as a feed swiped
// one screen at a time; the clip in sight plays there (shortsPlay.ts), or with «Play in the feed» off a tap plays it in the
// app's player (mpv) with the feed after it as the queue. Loved ones kept, blocked ones left out (and let back in from
// their list), a clip deleted, the order shuffled again on request.
import { h, icon, iconButton, toast, openSheet } from '../ui/dom';
import { emptyPlace } from '../ui/emptyPlace';
import { nativePlatform } from '../native';
import { navigate } from '../router';
import { t, localDigits } from '../i18n';
import * as L from './vlib';
import type { Vid, LibPrefs } from './vlib';
import { feedPlay, type FeedPlay } from './shortsPlay';
import { keepOrder } from './shortsRules';
import { bottomBarTop } from '../ui/bottomBar';

type State = { loved: string[]; blocked: string[]; seed: number };
const KEY = 'kt.videos.shorts';
const state = (): State => { try { return { loved: [], blocked: [], seed: 1, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<State>) }; } catch { return { loved: [], blocked: [], seed: 1 }; } };
const save = (s: State) => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* full */ } };
const dur = (ms: number) => { const s = Math.round(ms / 1000); return localDigits(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`); };

const SHAPE = 'kt.videos.shape'; type Shape = { w: number; h: number; d: number };
const shapes = (): Record<string, Shape> => { try { return JSON.parse(localStorage.getItem(SHAPE) ?? '{}') as Record<string, Shape>; } catch { return {}; } };
/** Each walked video's width, height and length (ms) filled in, from what was read before or from the file itself;
 *  `redraw` once some were found. At most 400 read a visit, the chosen Shorts folders' first. */
async function shapeWalked(lib: Vid[], folders: () => string[], probe: (p: string) => Promise<L.Probe | null>, redraw: () => void): Promise<void> {
  const kept = shapes(); const key = (v: Vid) => `${v.path}|${v.mtime}|${v.size}`;
  const put = (v: Vid, s: Shape) => { v.width = s.w; v.height = s.h; if (!v.duration) v.duration = s.d; };
  const todo: Vid[] = [];
  for (const v of lib) { if (!v.walked || v.width || v.height) continue; const s = kept[key(v)]; if (s) put(v, s); else todo.push(v); }
  const fs = folders(); const inF = (v: Vid) => fs.some((f) => L.under(L.dirKey(v), f));
  const q = [...todo.filter(inF), ...todo.filter((v) => !inF(v))].slice(0, 400); let found = 0;
  for (let i = 0; i < q.length; i += 2) {
    await Promise.all(q.slice(i, i + 2).map(async (v) => { const r = await probe(v.path).catch(() => null); const vs = r?.streams.find((x) => x.type === 'video'); const s = { w: vs?.width ?? 0, h: vs?.height ?? 0, d: Math.round((r?.duration ?? 0) * 1000) }; kept[key(v)] = s; if (s.w || s.h) { put(v, s); found++; } }));
    if (found && (i % 40 === 38 || i + 2 >= q.length)) { found = 0; try { const ks = Object.keys(kept); for (const k of ks.slice(0, Math.max(0, ks.length - 5000))) delete kept[k]; localStorage.setItem(SHAPE, JSON.stringify(kept)); } catch { /* full */ } redraw(); }
  }
  if (q.length) try { localStorage.setItem(SHAPE, JSON.stringify(kept)); } catch { /* full */ }
}

export async function shortsView(out: HTMLElement, offs: (() => void)[]): Promise<void> {
  const V = await import('./videosLocal');
  if (!V.hasLibrary()) { out.append(emptyPlace('film', t('vlShorts'), t('vlShortsNoLibrary'), ['folder', t(nativePlatform() === 'android' ? 'videosPhone' : 'videosFiles'), () => navigate('/videos?tab=phone')])); return; }
  let st = state(); let pr = L.libPrefs(); let lovedOnly = false;
  const feed = h('div', { class: 'vl-shorts', role: 'feed', 'aria-label': t('vlShorts') });
  const lovedChip = h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: () => { lovedOnly = !lovedOnly; lovedChip.classList.toggle('on', lovedOnly); lovedChip.setAttribute('aria-pressed', String(lovedOnly)); draw(); } }, icon('heart'), t('vlShortsLoved'));
  const head = h('div', { class: 'row vl-shorts-head' }, h('div', { class: 'chips grow' }, lovedChip),
    iconButton('shuffle', t('vlShortsShuffle'), () => { st = { ...state(), seed: (Date.now() & 0x7fffffff) || 1 }; save(st); draw(); feed.scrollTop = 0; }),
    iconButton('eyeOff', t('vlShortsBlocked'), () => blockedSheet()),
    iconButton('settings', t('vlShortsSettings'), () => settingsSheet()));
  out.append(head, feed);
  // (The feed fills what is left above the bottom bar, so a clip's buttons are never under it, whatever the tabs take.)
  const fit = () => { if (!feed.isConnected) return; feed.style.height = `${Math.max(280, Math.round(bottomBarTop() - feed.getBoundingClientRect().top - 12))}px`; };
  requestAnimationFrame(fit); addEventListener('resize', fit); offs.push(() => removeEventListener('resize', fit));
  let lib: Vid[] = []; try { lib = await V.library(); } catch (e) { feed.append(h('p', { class: 'empty small' }, String((e as Error).message ?? e))); return; }
  let items: Vid[] = [];
  let play: FeedPlay | null = null; offs.push(() => play?.stop());
  const full = (path: string, at: number) => { const i = items.findIndex((x) => x.path === path); const v = lib.find((x) => x.path === path); if (v) void V.playList(pr.shortsAuto && i >= 0 ? items.slice(i) : [v], 0, at); };
  const shape = (path: string) => { const v = lib.find((x) => x.path === path); return !v?.width || !v.height ? 0 : (v.rot ?? 0) % 180 ? v.height / v.width : v.width / v.height; };
  const playing = () => { if (pr.shortsFeed) play ??= feedPlay({ feed, auto: () => pr.shortsAuto, shape, open: full }); else { play?.stop(); play = null; } };
  /** `keep`: the clip that plays goes on in its place, the clips seen so far before the new ones. */
  function draw(keep = false): void {
    playing(); const before = items.map((v) => v.path);
    st = state(); const all = L.shortsOf(L.visible(lib, pr.excluded), { maxMin: pr.shortsMaxMin, horizontal: pr.shortsHorizontal, folders: pr.shortsFolders, blocked: st.blocked });
    items = L.shuffled(lovedOnly ? all.filter((v) => st.loved.includes(v.path)) : all, st.seed);
    if (!items.length) { play?.watch([]); feed.replaceChildren(h('p', { class: 'empty small' }, lovedOnly ? t('vlShortsNoLoved') : t('vlShortsNone'))); return; }
    const had = new Map(keep && play ? [...feed.querySelectorAll<HTMLElement>('.vl-short')].map((e) => [e.dataset.path!, e]) : []);
    if (!had.size) feed.replaceChildren(...items.slice(0, 200).map((v, i) => card(v, i)));
    else {
      items = keepOrder(before, items); const now = items.slice(0, 200); const want = new Set(now.map((v) => v.path)); for (const [p, e] of had) if (!want.has(p)) e.remove();
      now.forEach((v, i) => { const e = had.get(v.path); if (e) { e.setAttribute('aria-posinset', String(i + 1)); e.setAttribute('aria-setsize', String(items.length)); } else feed.append(card(v, i)); });
    }
    play?.watch([...feed.querySelectorAll<HTMLElement>('.vl-short')]);
  }
  /** One clip taken out of the feed; with the last of those drawn, the feed is drawn again: the next ones, or that none is left. */
  const takeOut = (el: HTMLElement): void => { el.remove(); if (!feed.querySelector('.vl-short')) { draw(); feed.scrollTop = 0; } };
  const card = (v: Vid, i: number): HTMLElement => {
    const loved = st.loved.includes(v.path);
    const pic = V.thumb(v); pic.classList.add('vl-short-pic');
    const love = iconButton('heart', loved ? t('vlShortsUnlove') : t('vlShortsLove'), () => { const s = state(); const on = !s.loved.includes(v.path); s.loved = on ? [v.path, ...s.loved] : s.loved.filter((x) => x !== v.path); save(s); st = s; love.classList.toggle('on', on); love.setAttribute('aria-pressed', String(on)); toast(on ? t('vlShortsLovedToast') : t('vlShortsUnlovedToast')); });
    love.classList.toggle('on', loved); love.setAttribute('aria-pressed', String(loved));
    const el = h('article', { class: 'vl-short', 'data-path': v.path, 'aria-posinset': String(i + 1), 'aria-setsize': String(items.length) },
      h('button', { type: 'button', class: 'vl-short-play', 'aria-label': `${t('play')} ${v.name}`, onclick: () => { if (play) play.tap(el); else full(v.path, 0); } }, pic, h('span', { class: 'vl-short-icon' }, icon('play'))),
      h('div', { class: 'vl-short-side' }, love,
        // (Out of the feed's queue too, and a deleted one out of the library read here: it does not come back on a redraw.)
        iconButton('eyeOff', t('vlShortsBlock'), () => { const s = state(); s.blocked = [...new Set([v.path, ...s.blocked])]; save(s); items = items.filter((x) => x.path !== v.path); takeOut(el); toast(t('vlShortsBlockedToast')); }),
        ...(V.canJobs() ? [iconButton('trash', t('delete'), () => { play?.hold(); V.deleteSheet([v], () => { items = items.filter((x) => x.path !== v.path); lib = lib.filter((x) => x.path !== v.path); takeOut(el); }); })] : []),
        iconButton('info', t('details'), () => void V.mediaInfoSheet(v.path, v.name, v.size))),
      h('div', { class: 'vl-short-text' }, h('b', { dir: 'auto' }, v.name), h('small', { class: 'src' }, [v.duration ? dur(v.duration) : '', L.baseOf(L.dirKey(v))].filter(Boolean).join(' · '))));
    return el;
  };
  const blockedSheet = () => {
    const sh = openSheet(t('vlShortsBlocked'), t('close')); const box = h('div', { class: 'dest-list' });
    const paint = () => { const s = state(); box.replaceChildren(...(s.blocked.length ? s.blocked.map((p) => h('div', { class: 'dest-row' }, icon('film'), h('span', { class: 'grow files-main', dir: 'auto' }, L.baseOf(p)), iconButton('eye', t('vlShortsUnblock'), () => { const x = state(); x.blocked = x.blocked.filter((y) => y !== p); save(x); paint(); draw(true); }))) : [h('p', { class: 'hint' }, t('vlShortsBlockedNone'))])); };
    paint(); sh.body.append(box);
  };
  const settingsSheet = () => {
    const sh = openSheet(t('vlShortsSettings'), t('close'), { onClose: () => { pr = L.libPrefs(); draw(true); } }); sh.el.classList.add('vl-opts');
    const set = (o: Partial<LibPrefs>) => { pr = L.setLibPrefs(o); };
    const sw = (label: string, on: boolean, f: (v: boolean) => void, hint?: string) => h('label', { class: 'row switch-row' }, h('span', null, label, hint ? h('small', { class: 'src' }, hint) : null), h('input', { type: 'checkbox', role: 'switch', checked: on, onchange: (e: Event) => f((e.target as HTMLInputElement).checked) }));
    const mins = h('div', { class: 'chips vl-seg', role: 'radiogroup', 'aria-label': t('vlShortsMaxMin') });
    const paintMins = () => mins.replaceChildren(...[1, 2, 3, 5, 10].map((m) => h('button', { type: 'button', class: 'chip' + (pr.shortsMaxMin === m ? ' on' : ''), role: 'radio', 'aria-checked': String(pr.shortsMaxMin === m), onclick: () => { set({ shortsMaxMin: m }); paintMins(); } }, t('vlMinutes', { n: localDigits(m) })))); paintMins();
    const folders = h('div', { class: 'dest-list' });
    const paintFolders = () => folders.replaceChildren(...(pr.shortsFolders.length ? pr.shortsFolders.map((p) => h('div', { class: 'dest-row' }, icon('folder'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, L.baseOf(p)), h('small', { class: 'src', dir: 'ltr' }, p)), iconButton('close', t('remove'), () => { set({ shortsFolders: pr.shortsFolders.filter((x) => x !== p) }); paintFolders(); }))) : [h('p', { class: 'hint' }, t('vlShortsAllFolders'))]));
    paintFolders();
    const pickFolder = () => { const fs = L.groupFolders(L.visible(lib, pr.excluded)).sort((a, b) => a.name.localeCompare(b.name)); const s2 = openSheet(t('vlShortsAddFolder'), t('close'), { stack: true }); s2.body.append(h('div', { class: 'dest-list' }, ...fs.map((f) => h('button', { type: 'button', class: 'dest-row', onclick: () => { if (!pr.shortsFolders.includes(f.key)) set({ shortsFolders: [...pr.shortsFolders, f.key] }); s2.close(); paintFolders(); } }, icon('folder'), h('span', { class: 'grow files-main' }, h('span', { class: 'name', dir: 'auto' }, f.name), h('small', { class: 'src', dir: 'ltr' }, f.key)))))); };
    const auto = sw(t('vlShortsAuto'), pr.shortsAuto, (v) => set({ shortsAuto: v }), ' '); const autoHint = () => { auto.querySelector('small')!.textContent = pr.shortsFeed ? t('vlShortsAutoFeedHint') : t('vlShortsAutoHint'); }; autoHint();
    sh.body.append(sw(t('vlShortsHorizontal'), pr.shortsHorizontal, (v) => set({ shortsHorizontal: v }), t('vlShortsHorizontalHint')), h('div', { class: 'vl-opt' }, h('span', { class: 'vl-opt-label' }, t('vlShortsMaxMin')), mins),
      sw(t('vlShortsFeed'), pr.shortsFeed, (v) => { set({ shortsFeed: v }); autoHint(); }, t('vlShortsFeedHint')), auto,
      h('h4', null, t('vlShortsFolders')), folders, h('div', { class: 'row-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: pickFolder }, icon('folderPlus'), t('vlShortsAddFolder'))));
  };
  // (A file found by the app's own walk — every one on a computer — has no picture size or length from a media index:
  // read from the file (kept by path, time and size), else no Shorts could ever be found among them.)
  void shapeWalked(lib, () => pr.shortsFolders, V.probe, () => { if (feed.isConnected) draw(true); });
  draw(); void offs;
}
