// Words in the Add sheet instead of a link: YouTube searched for them — by yt-dlp, once per press, never while typing —, and
// the videos found, to pick from. The last search stays, so there is a way back from a video's page to what was found.
import { h, icon } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { clock } from '../downloads/videoCut';
import { archiveMap, type Got } from '../video/archive';
import { videoKey } from '../video/archiveKey';
import { videoError } from '../video/errors';
import { wordsOf } from '../video/sites';
import { VIDEO_ADDON, forgetPageInfo, pageInfo, videoEnabled, videoShell, videoSupported, type ListEntry } from '../video/ytdlp';
import { styles as videoStyles } from './videoStyles';
import css from '../styles/videosearch.css' with { type: 'text' };

export const styles = (): void => { videoStyles(); if (!document.getElementById('vsearch-css')) document.head.append(h('style', { id: 'vsearch-css' }, css as string)); };
const STEP = 20, MOST = 100;
interface Found { words: string; n: number; rows: ListEntry[]; more: boolean }
let last: Found | null = null;

export interface SearchPanel {
  el: HTMLElement;
  /** What the field says now. */ text(value: string): void;
  /** The field holds words that can be searched for. */ on(): boolean;
  /** The press. */ run(): Promise<void>;
  stop(): void;
}
/** `open`: a video chosen; `words`: back to the words of the last search; `quiet`: the look at an empty field (a video site was asked for). */
export function searchPanel(host: { open(url: string): void; words(w: string): void; told(): void; start: boolean }): SearchPanel {
  const el = h('div', { class: 'vs' }); const can = videoSupported(); let words: string | null = null; let from: string | null = null; let ac: AbortController | null = null; let got = new Map<string, Got>();
  const bones = (n: number): HTMLElement[] => Array.from({ length: n }, () => h('div', { class: 'vs-row bone', 'aria-hidden': 'true' }, h('span', { class: 'vp-item-pic' }), h('span', { class: 'vp-item-text' }, h('span', { class: 'vp-bone' }), h('span', { class: 'vp-bone short' }))));
  const row = (e: ListEntry): HTMLElement => {
    const had = got.has(videoKey(e.url, e.id, e.site)); const badge = e.live ? h('small', { class: 'live' }, t('videoLive')) : e.soon ? h('small', null, t('vsSoon')) : e.duration ? h('small', { dir: 'ltr' }, localDigits(clock(Math.round(e.duration)))) : null;
    return h('button', { type: 'button', class: 'vs-row', onclick: () => { from = e.url; host.open(e.url); } },
      h('span', { class: 'vp-item-pic' }, icon('film'), e.thumb ? h('img', { src: e.thumb, alt: '', loading: 'lazy', decoding: 'async', referrerpolicy: 'no-referrer', onerror: (x: Event) => { (x.target as HTMLElement).remove(); } }) : null, badge),
      h('span', { class: 'vp-item-text' }, h('b', { dir: 'auto' }, e.title || e.url), e.by ? h('small', { dir: 'auto' }, e.by) : null, had ? h('small', { class: 'vs-had' }, icon('check'), t('vpHad')) : null));
  };
  const list = (f: Found): HTMLElement => h('div', { class: 'vs-list', role: 'group', 'aria-label': t('vsFor', { q: f.words }) }, ...f.rows.map(row), f.more ? h('button', { type: 'button', class: 'btn text vs-more', onclick: () => void ask(f.words, f.n + STEP) }, icon('chevronDown'), t('fvMore')) : null);
  const draw = (): void => {
    if (words) { if (last?.words === words) el.replaceChildren(...(last.rows.length ? [list(last)] : [h('p', { class: 'vs-none' }, icon('search'), h('b', null, t('vsNone')), h('small', null, t('vsNoneHint')))])); else el.replaceChildren(h('p', { class: 'vp-note' }, t('vsHint'))); return; }
    // (A video opened from what was found: the way back stands above it.)
    if (from && last) { const l = last; el.replaceChildren(h('button', { type: 'button', class: 'btn text small vs-back', onclick: () => { from = null; host.words(l.words); } }, icon('back'), h('span', { dir: 'auto' }, t('vsBack', { q: l.words })))); return; }
    if (host.start && can && !now) { el.replaceChildren(h('button', { type: 'button', class: 'btn text small vs-works', onclick: () => void import('./videoWorks').then((m) => m.worksWith()) }, icon('info'), t('vwTitle'))); return; }
    el.replaceChildren();
  };
  const ask = async (w: string, n: number): Promise<void> => {
    styles(); ac?.abort(); const my = ac = new AbortController(); const more = last?.words === w && n > STEP ? last : null; const url = `ytsearch${n}:${w}`;
    if (!videoEnabled()) { const { needAddon } = await import('../addons/need'); if (!(await needAddon(VIDEO_ADDON, t('addonWhyVideo'), { start: true })) || my.signal.aborted) return; }
    el.setAttribute('aria-busy', 'true'); if (more) { el.querySelector('.vs-more')?.replaceWith(...bones(2)); } else el.replaceChildren(h('div', { class: 'vs-list', role: 'status', 'aria-label': t('vsAsking') }, ...bones(5)));
    try {
      const [i, a] = await Promise.all([pageInfo(url, true, { signal: my.signal }), archiveMap().catch(() => got)]); if (my.signal.aborted) return; got = a;
      const rows = i.kind === 'playlist' ? i.entries.filter((e) => e.url && !e.gone) : []; last = { words: w, n, rows, more: rows.length >= n && n < MOST && rows.length > (more?.rows.length ?? 0) }; const at = el.closest('.sheet-body')?.scrollTop; draw(); if (more && at !== undefined) el.closest('.sheet-body')!.scrollTop = at;
    } catch (e) {
      if (my.signal.aborted) return; const err = videoError(e, videoShell()); if (more) { draw(); return; }
      el.replaceChildren(h('div', { class: 'video-failed' }, h('p', { class: 'video-err-msg', dir: 'auto' }, icon('alert'), ' ', t(err.kind === 'other' || err.kind === 'unsupported' ? 'vsFailed' : err.key as 'vErrOther')), h('div', { class: 'video-err-actions' }, h('button', { type: 'button', class: 'btn tonal small', onclick: () => { forgetPageInfo(url); void ask(w, n); } }, icon('refresh'), t('vTryAgain'))),
        err.raw ? h('details', { class: 'video-why' }, h('summary', null, t('vDetails')), h('p', { class: 'src small', dir: 'ltr' }, err.raw)) : null));
    } finally { if (my === ac) el.removeAttribute('aria-busy'); }
  };
  let now = '';
  const text = (value: string): void => { const v = value.trim(); if (v === now && el.childNodes.length) return; now = v; ac?.abort(); words = can ? wordsOf(v) : null; if (words) from = null; else if (from && v !== from) from = null; if (words || host.start) styles(); draw(); host.told(); };
  return { el, text, on: () => words !== null, run: async () => { if (words) await ask(words, STEP); }, stop: () => ac?.abort() };
}
