// «Follow this channel»: the button beside the picker, and a follow's own settings (its parts, the quality, the folder,
// ask or download, Wi-Fi, how often, how many).
import { h, icon, openSheet, pickButton, toast } from '../ui/dom';
import { offerUndo } from '../ui/undo';
import { t, localDigits } from '../i18n';
import { ktPlugin } from '../native';
import { addFollow, channelOf, check, follows, followed, followFrom, newFollow, onFollowsChange, refollow, setFollow, unfollow, type Follow } from '../video/follow';
import { qualities } from '../video/followOpts';
import type { PageInfo } from '../video/ytdlp';
import { block, chip, chips, sw } from './videoBits';
import { styles as videoStyles } from './videoStyles';
import css from '../styles/follow.css' with { type: 'text' };

export const styles = (): void => { videoStyles(); if (!document.getElementById('follow-css')) document.head.append(h('style', { id: 'follow-css' }, css as string)); };
export const everyWords = (n: number): string => (n === 24 ? t('fvDaily') : n === 168 ? t('fvWeekly') : t('followEvery', { h: localDigits(n) }));
const TABS: [string, 'vTabVideos' | 'vTabShorts' | 'vTabLive'][] = [['videos', 'vTabVideos'], ['shorts', 'vTabShorts'], ['live', 'vTabLive']];
export const lineOf = (f: Follow): string => [f.auto ? t('fvAuto') : t('fvAsk'), everyWords(f.every), f.wifi ? t('fvWifi') : ''].filter(Boolean).join(' · ');

/** Off, with the way back. */
export function stopFollowing(f: Follow, after?: () => void): void { const all = follows(), at = all.findIndex((x) => x.id === f.id), was = all[at] ?? f; unfollow(f.id); after?.(); offerUndo(t('unfollowed', { name: f.title }), () => { refollow(was, at); after?.(); }, () => { unfollow(f.id); after?.(); }); }

/** The settings of one that is followed; none: a new one, by its link. */
export function followSheet(f: Follow | null, given = ''): void {
  styles(); const n: Follow = f ? { ...f } : newFollow(given); const sh = openSheet(f ? f.title : t('followAdd'), t('close'), { stack: true }); sh.el.classList.add('fv-sheet');
  const url = h('input', { type: 'url', class: 'field', dir: 'ltr', value: given, placeholder: 'https://www.youtube.com/@…', autocapitalize: 'off', spellcheck: 'false', 'aria-label': t('followUrl'), oninput: () => { n.url = url.value.trim(); if (!f && !n.tabs && channelOf(n.url)) n.tabs = ['videos', 'live']; draw(); } }) as HTMLInputElement; if (!f && channelOf(given)) n.tabs = ['videos', 'live'];
  const line = (label: string, control: HTMLElement): HTMLElement => h('div', { class: 'fv-line' }, h('span', null, label), control);
  const parts = h('div'), lines = h('div', { class: 'fv-lines' });
  const pickDir = async (): Promise<void> => { try { const d = window.kurokawaTools?.pickDir ? await window.kurokawaTools.pickDir() : ktPlugin() ? (await ktPlugin()!.pickDir()).dir : null; if (!d || !(await (await import('./folderAccess')).ensureFolderAccess(d))) return; n.dir = d; draw(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } };
  const draw = (): void => {
    const c = channelOf(n.url); parts.hidden = !c; const on = n.tabs ?? TABS.map(([k]) => k);
    parts.replaceChildren(block(t('fvParts'), chips(t('fvParts'), ...TABS.map(([k, w]) => chip(t(w), on.includes(k), () => { const next = on.includes(k) ? on.filter((x) => x !== k) : [...on, k]; if (!next.length) return; n.tabs = TABS.map(([x]) => x).filter((x) => next.includes(x)); draw(); }, { ic: on.includes(k) ? 'check' : undefined })))));
    lines.replaceChildren(
      line(t('videoQuality'), pickButton(t('videoQuality'), qualities() as [string, string, string?][], n.q ?? '', (v) => { n.q = v || undefined; }, t('close'))),
      h('button', { type: 'button', class: 'fv-dir', onclick: () => void pickDir() }, icon('folder'), h('span', null, t('fvFolder'), h('small', { dir: 'auto' }, n.dir || t('fvAsUsual'))), icon('chevronRight')),
      sw(t('fvAutoSwitch'), n.auto, (v) => { n.auto = v; draw(); }, t(n.auto ? 'fvAutoOn' : 'fvAutoOff')),
      ...(n.auto ? [line(t('followMax'), pickButton(t('followMax'), [1, 3, 5, 10, 20].concat([1, 3, 5, 10, 20].includes(n.max) ? [] : [n.max]).sort((a, b) => a - b).map((x): [string, string] => [String(x), localDigits(x)]), String(n.max), (v) => { n.max = Number(v); }, t('close')))] : []),
      sw(t('fvWifi'), !!n.wifi, (v) => { n.wifi = v || undefined; }, t('fvWifiHint')),
      line(t('followEveryLabel'), pickButton(t('followEveryLabel'), [3, 6, 12, 24, 168].concat([3, 6, 12, 24, 168].includes(n.every) ? [] : [n.every]).sort((a, b) => a - b).map((x): [string, string] => [String(x), everyWords(x)]), String(n.every), (v) => { n.every = Number(v); }, t('close'))));
  };
  const save = (): void => {
    if (f) { setFollow(f.id, { tabs: n.tabs, q: n.q, dir: n.dir, auto: n.auto, max: n.max, wifi: n.wifi, every: n.every }); sh.close(); return; }
    if (!/^https?:\/\/[^\s/]+\.[^\s/]+/i.test(n.url)) { toast(t('invalidLink'), 'error'); url.focus(); return; }
    const c = channelOf(n.url); if (c) { n.url = c.root; if (!n.tabs) n.tabs = ['videos', 'live']; } if (followed(n.url)) { toast(t('fvAlready')); sh.close(); return; }
    if (!n.title || n.title === given) n.title = n.url; addFollow(n); sh.close(); toast(t('fvOn', { name: n.title.replace(/^https?:\/\/(www\.)?/, '') })); void check(n);
  };
  sh.body.append(...(f ? [] : [h('div', null, h('p', { class: 'label' }, t('followUrl')), url), h('p', { class: 'fv-note' }, t('fvOnlyNew'))]), parts, lines, ...(f ? [h('button', { type: 'button', class: 'btn text fv-off', onclick: () => { sh.close(); stopFollowing(f); } }, icon('bellOff'), t('fvStop'))] : []));
  sh.actions.append(h('button', { type: 'button', class: 'btn primary', onclick: save }, icon(f ? 'check' : 'bell'), t(f ? 'save' : 'fvFollow'))); draw(); if (!f && !given) setTimeout(() => url.focus(), 300);
}

/** «Follow» for the page that is open; «Following» opens its settings. None for a page that nothing new comes to. */
export function followButton(page: PageInfo, url: string): HTMLElement | null {
  const at = page.kind === 'video' ? page.channelUrl : page.url || url; if (!at || /^ytsearch/i.test(at)) return null; styles(); const b = h('button', { type: 'button', class: 'btn tonal vp-follow', 'data-k': 'follow' });
  const draw = (): void => { const is = followed(at); b.classList.toggle('on', !!is); b.replaceChildren(icon(is ? 'check' : 'bell'), t(is ? 'fvFollowing' : page.kind === 'video' || channelOf(at) ? 'fvFollowChannel' : 'fvFollowList')); };
  b.onclick = () => { const is = followed(at); if (is) { followSheet(is); return; } const f = followFrom(page, url); addFollow(f); draw(); toast(t('fvOn', { name: f.title }), 'info', 5000, { label: t('fvSettings'), run: () => { const now = followed(at); if (now) followSheet(now); } }); if (!f.lastAt) void check(f); };
  draw(); const off = onFollowsChange(() => { if (b.isConnected) draw(); else if (gone++ > 4) off(); }); let gone = 0; return b;
}
