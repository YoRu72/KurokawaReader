// Videos → Following: the new videos of the followed channels with their pictures, to pick from, and the channels.
import { h, icon, iconButton, toast } from '../ui/dom';
import { emptyPlace } from '../ui/emptyPlace';
import { offerUndo } from '../ui/undo';
import { t, localDigits } from '../i18n';
import { conn } from '../manga/conn';
import { navigate } from '../router';
import { near } from './checksCard';
import { clock } from '../downloads/videoCut';
import { dismiss, follows, lookAll, news, onFollowsChange, takeNew, takeNext, type Follow, type New } from '../video/follow';
import { say, seen } from '../video/followCheck';
import { videoEnabled } from '../video/ytdlp';
import { followSheet, lineOf, styles } from './followSheet';
import { tick } from './videoBits';

const PAGE = 60; const nameOf = (x: New): string => `${x.f}|${x.k}`;
export function followView(content: HTMLElement, offs: (() => void)[]): void {
  styles(); let on = new Set<string>(); let shown = PAGE; let busy = false; let taking = false;
  const root = h('div', { class: 'fv' }); content.replaceChildren(root); const fresh = h('section', { class: 'fv-sec' }), channels = h('section', { class: 'fv-sec' });
  const img = (src: string | undefined) => (src ? h('img', { src, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (e: Event) => { (e.target as HTMLElement).remove(); } }) : null);
  const look = async (): Promise<void> => { if (busy) return; if (!conn().online) { toast(t('updateOffline'), 'error'); return; } busy = true; draw(); try { const r = await lookAll({ force: true }); await say(r.found, r.added); const n = r.found.reduce((a, f) => a + f.items.length, 0); if (r.failed) toast(t('fvFailedN', { n: localDigits(r.failed) }), 'error'); else if (!n) toast(t('followNothingNew')); } finally { busy = false; draw(); } };
  const row = (x: New): HTMLElement => { const k = nameOf(x), is = on.has(k); return h('div', { class: `vp-item${is ? ' on' : ''}` }, h('button', { type: 'button', class: 'vp-item-main', role: 'checkbox', 'aria-checked': String(is), 'data-k': k, onclick: () => { if (is) on.delete(k); else on.add(k); draw(); } }, tick(), h('span', { class: 'vp-item-pic' }, img(x.w.thumb), icon('film'), x.w.dur ? h('small', { dir: 'ltr' }, localDigits(clock(x.w.dur))) : null), h('span', { class: 'vp-item-text' }, h('b', { dir: 'auto' }, x.w.title || x.w.url), h('small', { dir: 'auto' }, [x.from, x.w.at ? near(x.w.at) : ''].filter(Boolean).join(' · '))))); };
  const take = async (xs: New[]): Promise<void> => { taking = true; draw(); try { const n = await takeNew(xs); for (const x of xs) on.delete(nameOf(x)); void seen(xs.map((x) => x.k)); const left = xs.length - n; toast(n ? t('fvAdded', { n: localDigits(n) }) : t('fvCannot'), n ? 'info' : 'error', 4000, n ? { label: t('navDownloads'), run: () => navigate('/') } : undefined); if (left && n) toast(t('fvLeft', { n: localDigits(left) }), 'error'); } finally { taking = false; draw(); } };
  const channel = (f: Follow): HTMLElement => { const n = f.wait?.length ?? 0; return h('button', { type: 'button', class: 'fv-ch', 'data-follow': f.id, onclick: () => followSheet(follows().find((x) => x.id === f.id) ?? f) }, h('span', { class: 'fv-face' }, [...f.title.replace(/^https?:\/\/(www\.)?/, '')][0]?.toUpperCase() ?? '', img(f.pic)), h('span', { class: 'fv-ch-text' }, h('b', { dir: 'auto' }, f.title.replace(/^https?:\/\/(www\.)?/, '')), h('small', null, lineOf(f)), f.error ? h('small', { class: 'bad' }, t('fvFailed')) : h('small', null, f.checking ? t('checking') : f.lastAt ? t('mgdChecked', { ago: near(f.lastAt) }) : t('fvFirst'))), n ? h('span', { class: 'fv-n', 'aria-label': t('ntVideosN', { n: localDigits(n) }) }, localDigits(n)) : null, icon('settings')); };
  const draw = (): void => {
    const all = news(), fs = follows(); const names = new Set(all.map(nameOf)); on = new Set([...on].filter((k) => names.has(k))); const had = document.activeElement instanceof HTMLElement && root.contains(document.activeElement) ? document.activeElement.dataset.k : undefined;
    if (!fs.length) { root.replaceChildren(emptyPlace('bell', t('followEmpty'), videoEnabled() ? t('fvEmptyText') : t('videoYtdlpMissingLong'), ['plus', t('followAdd'), () => followSheet(null)])); return; }
    const picked = all.filter((x) => on.has(nameOf(x))); const waiting = fs.filter((f) => f.auto && f.wait?.length); const again = iconButton('refresh', t('followCheckAll'), () => void look()); again.classList.toggle('busy', busy); (again as HTMLButtonElement).disabled = busy;
    fresh.hidden = !all.length; fresh.replaceChildren(h('div', { class: 'fv-head' }, h('h2', null, t('ntVideos'), h('small', null, localDigits(all.length))), h('button', { type: 'button', class: 'btn text', 'data-k': 'all', onclick: () => { on = picked.length === all.length ? new Set() : new Set(all.map(nameOf)); draw(); } }, t(picked.length === all.length ? 'fvUntick' : 'vpAll'))),
      h('div', { class: 'vp-items' }, ...all.slice(0, shown).map(row)), ...(all.length > shown ? [h('button', { type: 'button', class: 'btn tonal fv-more', onclick: () => { shown += PAGE; draw(); } }, t('fvMore'))] : []),
      ...(picked.length ? [h('div', { class: 'fv-bar' }, h('button', { type: 'button', class: 'btn primary', 'data-k': 'get', disabled: taking, onclick: () => void take(picked) }, icon('download'), t('fvGetN', { n: localDigits(picked.length) })), h('button', { type: 'button', class: 'btn tonal', 'data-k': 'drop', disabled: taking, onclick: () => { const undo = dismiss(picked); void seen(picked.map((x) => x.k)); on = new Set(); draw(); offerUndo(t('fvDropped', { n: localDigits(picked.length) }), () => { undo(); draw(); }, () => { dismiss(picked); draw(); }); } }, icon('close'), t('fvDrop')))] : []));
    channels.replaceChildren(h('div', { class: 'fv-head' }, h('h2', null, t('fvChannels'), h('small', null, localDigits(fs.length))), again, h('button', { type: 'button', class: 'btn tonal', onclick: () => followSheet(null) }, icon('plus'), t('fvAdd'))),
      ...(videoEnabled() ? [] : [h('p', { class: 'fv-note' }, t('videoYtdlpMissingLong'))]), ...(all.length ? [] : [h('p', { class: 'fv-note' }, t('fvNothing'))]), h('div', { class: 'fv-chs' }, ...fs.map(channel)),
      ...waiting.map((f) => h('button', { type: 'button', class: 'btn tonal fv-more', disabled: taking, onclick: async () => { taking = true; draw(); try { const n = await takeNext(f.id); toast(n ? t('fvAdded', { n: localDigits(n) }) : t('fvCannot'), n ? 'info' : 'error'); } finally { taking = false; draw(); } } }, icon('download'), t('fvRest', { name: f.title, n: localDigits(f.wait!.length) }))));
    if (fresh.parentElement !== root) root.replaceChildren(fresh, channels); if (had) root.querySelector<HTMLElement>(`[data-k="${CSS.escape(had)}"]`)?.focus({ preventScroll: true });
  };
  draw(); offs.push(onFollowsChange(draw)); void seen();
}
