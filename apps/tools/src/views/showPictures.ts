// A show's, a film's or a series' pictures: its cover or poster, its banner, and those the services it is known by hold;
// gathered in one list without repeats, shown as a row on its page, each opened large with the others a swipe away
// (views/pictureViewer.ts, loaded when the first one is opened). Links only: none of these pictures is kept by the app.
import css from '../styles/show-pictures.css' with { type: 'text' };
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { rail } from '../ui/discover';

export type ShotKind = 'poster' | 'wide' | 'banner' | 'face';
/** `url` for the screen; `small` for rows and the strip; `full` once it is zoomed in. */
export interface Shot { url: string; small?: string; full?: string; kind: ShotKind; title?: string; sub?: string }
const SHAPE: Record<ShotKind, number> = { poster: 2 / 3, wide: 16 / 9, banner: 16 / 9, face: 0.64 };
export function picturesCss(): void { if (!document.getElementById('show-pictures-css')) document.head.append(h('style', { id: 'show-pictures-css' }, css as string)); }

/** The lists as one, each picture once (the same one is often held by more than one service, or in two sizes). */
export function joinShots(...lists: (Shot | null | undefined | false)[][]): Shot[] {
  const key = (u: string) => u.replace(/^https?:\/\//, '').replace(/[?#].*$/, '').replace(/\/(extraLarge|large|medium|small|big|w\d+|original)(?=\/)/gi, '/·').replace(/_t(?=\.\w+$)/, '');
  const by = new Map<string, Shot>(); for (const s of lists.flat()) if (s && s.url && !twins.has(s.url) && !by.has(key(s.url))) by.set(key(s.url), s); return [...by.values()];
}
/** Pictures found to be another service's copy of one before them (its address differs, so only the look tells). */
const twins = new Set<string>(); const looks = new Map<string, Promise<boolean[] | null>>();
/** A picture's look in 64 answers — whether each square of a tiny grey copy is darker than the next —; null where its host
 *  does not let it be read. */
function lookOf(u: string): Promise<boolean[] | null> {
  let p = looks.get(u); if (p) return p;
  p = (async () => {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.src = u; await im.decode(); const c = document.createElement('canvas'); c.width = 9; c.height = 8; const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, 9, 8);
    const d = x.getImageData(0, 0, 9, 8).data; const grey = (i: number) => d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114; const out: boolean[] = []; for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) out.push(grey(r * 9 + k) < grey(r * 9 + k + 1));
    // (One plain colour says nothing.)
    const up = out.filter(Boolean).length; return up < 6 || up > 58 ? null : out;
  })().catch(() => null); looks.set(u, p); return p;
}
/** Which of these are copies of one before them (measured on fifteen shows: 0 to 3 of 64 apart for a copy, 13 and more
 *  for another picture). Only the first ones are looked at: those are the ones from different services. */
async function findTwins(xs: Shot[]): Promise<boolean> {
  const few = xs.slice(0, 8); const ls = await Promise.all(few.map((s) => lookOf(s.small ?? s.url))); let found = false;
  for (let i = 1; i < few.length; i++) for (let j = 0; j < i; j++) { const a = ls[i], b = ls[j]; if (a && b && !twins.has(few[j].url) && a.reduce((n, v, k) => n + Number(v !== b[k]), 0) <= 6) { twins.add(few[i].url); found = true; break; } }
  return found;
}
/** The film database's pictures (the reader's own key), as many as it gives; none without a key or when it does not answer. */
export function tmdbShots(tm: { backdrops: string[]; posters: string[] }, img: (p: string, size: string) => string | undefined): Shot[] {
  const of = (kind: ShotKind, big: string) => (p: string): Shot => ({ kind, url: img(p, big)!, small: img(p, 'w300')!, full: img(p, 'original')! });
  return [...tm.backdrops.map(of('wide', 'w1280')), ...tm.posters.map(of('poster', 'w780'))];
}
/** A catalogue's poster address in the sizes it has: the small one for rows, the largest when zoomed in. */
export function posterShot(u: string | undefined, kind: ShotKind = 'poster'): Shot | null {
  if (!u) return null; const m = /^(https?:\/\/images\.metahub\.space\/[^/]+\/)(?:small|medium|large|big)(\/.+)$/i.exec(u);
  return m && kind === 'poster' ? { kind, url: `${m[1]}large${m[2]}`, small: `${m[1]}small${m[2]}`, full: `${m[1]}big${m[2]}` } : m ? { kind, url: `${m[1]}medium${m[2]}`, small: `${m[1]}small${m[2]}` } : { kind, url: u };
}

let opening = false;
/** The pictures large, from the `at`th; `label` names them all (the show's title). */
export async function openShots(xs: Shot[], at: number, label: string, o: { onClose?: (at: number) => void } = {}): Promise<void> {
  // (Two quick taps are one.)
  if (!xs.length || opening || document.querySelector('.pv:not(.closing)')) return; opening = true; const { openPictures } = await import('./pictureViewer').finally(() => { opening = false; }); const from = Math.max(0, Math.min(xs.length - 1, at));
  const by = new Map(xs.map((s, i) => [String(i), s]));
  // (Another page opened meanwhile — a link, a notification —: the pictures go with the page they were of.)
  let left = false; const leave = () => { left = true; v.close(); }; window.addEventListener('hashchange', leave, { once: true });
  const v = openPictures({ items: xs.map((s, i) => ({ id: String(i), title: s.title ?? label, sub: s.sub })), start: from, label, name: 'show pictures', ratio: SHAPE[xs[from].kind], onClose: (i) => { window.removeEventListener('hashchange', leave); if (!left) o.onClose?.(i); },
    load: (p, size) => { const s = by.get(p.id); return s ? (size === 'small' ? s.small ?? s.url : size === 'full' ? s.full ?? s.url : s.url) : null; } });
}
/** The opener for one picture of a list, found by its address (a cover changed since it was drawn: the first). */
export const openAt = (xs: () => Shot[], url: string | undefined, label: () => string) => (): void => { const list = xs(); void openShots(list, Math.max(0, list.findIndex((s) => s.url === url)), label()); };

/** A picture on the page made a button of its own: a tap, Enter or the space bar opens it. */
export function openable(im: HTMLElement, label: string, open: () => void): HTMLElement {
  im.classList.add('sp-open'); im.tabIndex = 0; im.setAttribute('role', 'button'); im.setAttribute('aria-label', label); im.addEventListener('click', open);
  im.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } }); return im;
}

/** The row on the page, drawn anew only when the pictures changed (it keeps where it was scrolled to). Fewer than
 *  `least` are no row: the cover and the banner are on the page already, and open from there. */
export function picturesRow(label: () => string, title = t('tmGallery'), least = 3): (xs: Shot[]) => HTMLElement | null {
  let was = ''; let el: HTMLElement | null = null;
  return (xs) => {
    const now = xs.map((s) => s.url).join('\n'); if (now === was) return el; was = now; if (xs.length < least) return (el = null);
    picturesCss(); const r = rail(title); r.el.classList.add('sp-rail');
    const fill = () => { const left = xs.filter((s) => !twins.has(s.url)); r.fill(left.map((s, i) => {
      const b = h('button', { type: 'button', class: `sp-pic k-${s.kind}`, 'aria-label': `${title} ${localDigits(i + 1)}`, style: { aspectRatio: String(SHAPE[s.kind]) }, onclick: () => void openShots(left, i, label()) });
      // (One that is no longer there takes no place.)
      b.append(h('img', { src: s.small ?? s.url, alt: '', loading: 'lazy', decoding: 'async', onerror: () => { b.hidden = true; } })); return b;
    })); };
    // (Looked at when the row comes near the screen: nothing is loaded for a row nobody scrolls to.)
    fill(); const near = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; near.disconnect(); void findTwins(xs).then((y) => { if (y && was === now) fill(); }); }, { rootMargin: '300px' }); near.observe(r.el);
    return (el = r.el);
  };
}
