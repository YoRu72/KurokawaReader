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
const twins = new Set<string>(); const looks = new Map<string, Promise<number[] | null>>();
/** A picture's look: a tiny grey copy, 16 by 16, its average light taken away and its contrast made one; null where its
 *  host does not let it be read, and for one plain colour (which says nothing). */
function lookOf(u: string): Promise<number[] | null> {
  let p = looks.get(u); if (p) return p;
  p = (async () => {
    const im = new Image(); im.crossOrigin = 'anonymous';
    // (An address of its own: the copy the page has shown already was kept without leave to be read, and would be given again.)
    im.src = /^https?:/.test(u) ? `${u}${u.includes('?') ? '&' : '?'}look` : u; await im.decode(); const c = document.createElement('canvas'); c.width = c.height = 16; const x = c.getContext('2d', { willReadFrequently: true })!; x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, 16, 16);
    const d = x.getImageData(0, 0, 16, 16).data; const grey = Array.from({ length: 256 }, (_, i) => d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114);
    const mean = grey.reduce((n, v) => n + v, 0) / 256; const size = Math.hypot(...grey.map((v) => v - mean)); return size < 96 ? null : grey.map((v) => (v - mean) / size);
  })().catch(() => null); looks.set(u, p); return p;
}
/** Which of these are copies of one before them (measured on 1180 posters and wide pictures: 0.98 and more alike for a
 *  copy cut or sized differently, 0.94 at most for another picture). Only the first ones of each shape are looked at:
 *  those are the ones from different services (a film database's posters stand behind its sixteen wide pictures). */
async function findTwins(xs: Shot[]): Promise<boolean> {
  const tall = (s: Shot) => s.kind === 'poster'; let found = false;
  await Promise.all([xs.filter(tall), xs.filter((s) => !tall(s))].map(async (all) => {
    const few = all.slice(0, 5); const ls = await Promise.all(few.map((s) => lookOf(s.small ?? s.url)));
    for (let i = 1; i < few.length; i++) for (let j = 0; j < i; j++) { const a = ls[i], b = ls[j]; if (a && b && !twins.has(few[j].url) && a.reduce((n, v, k) => n + v * b[k], 0) > 0.96) { twins.add(few[i].url); found = true; break; } }
  }));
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
  const items = xs.map((s, i) => ({ id: String(i), title: s.title ?? label, sub: s.sub }));
  // (Wide ones among them: the computer's side buttons stand at the window's edges, not in the middle of a wide picture.)
  const v = openPictures({ items, start: from, label, name: 'show pictures', cls: xs.some((s) => s.kind === 'wide' || s.kind === 'banner') ? 'sp-mixed' : undefined, ratio: SHAPE[xs[from].kind], onClose: (i) => { window.removeEventListener('hashchange', leave); if (!left) o.onClose?.(i); },
    load: (p, size) => { const s = by.get(p.id); return s ? (size === 'small' ? s.small ?? s.url : size === 'full' ? s.full ?? s.url : s.url) : null; } });
  // (Opened from the cover before the row was ever near: the second service's copy of it leaves the list — not the one looked at.)
  if (xs[from].kind !== 'face') void findTwins(xs).then((y) => { const here = items[v.at]; const rest = items.filter((p) => p === here || !twins.has(by.get(p.id)!.url)); if (y && rest.length < items.length) v.set(rest, rest.indexOf(here)); });
}
/** The opener for one picture of a list, found by its address (a cover changed since it was drawn: the first). */
export const openAt = (xs: () => Shot[], url: string | undefined, label: () => string) => (): void => { const list = xs(); void openShots(list, Math.max(0, list.findIndex((s) => s.url === url)), label()); };

/** A banner lies behind the head's own buttons: a tap on it opens it, but it is no button itself (the cover is). */
export const tapOpens = (im: HTMLElement, open: () => void): HTMLElement => { im.classList.add('sp-open'); im.addEventListener('click', open); return im; };

/** The row on the page, drawn anew only when the pictures changed (it keeps where it was scrolled to). Fewer than
 *  `least` are no row: the cover and the banner are on the page already, and open from there. */
export function picturesRow(label: () => string, title = t('tmGallery'), least = 3): (xs: Shot[]) => HTMLElement | null {
  let was = ''; let el: HTMLElement | null = null; let near: IntersectionObserver | null = null;
  return (xs) => {
    const now = xs.map((s) => s.url).join('\n'); if (now === was) return el; was = now; near?.disconnect(); if (xs.length < least) return (el = null);
    picturesCss(); const r = rail(title); r.el.classList.add('sp-rail');
    // (Copies taken out, only the cover and the banner may be left: no row for those.)
    const fill = () => { const left = xs.filter((s) => !twins.has(s.url)); r.el.hidden = left.length < least; r.fill(left.map((s, i) => {
      const b = h('button', { type: 'button', class: `sp-pic k-${s.kind}`, 'aria-label': `${title} ${localDigits(i + 1)}`, style: { aspectRatio: String(SHAPE[s.kind]) }, onclick: () => void openShots(left, i, label()) });
      // (One that is no longer there takes no place.)
      b.append(h('img', { src: s.small ?? s.url, alt: '', loading: 'lazy', decoding: 'async', onerror: () => { b.hidden = true; } })); return b;
    })); };
    // (Looked at when the row comes near the screen: nothing is loaded for a row nobody scrolls to.)
    fill(); const seen = near = new IntersectionObserver((es) => { if (!es.some((e) => e.isIntersecting)) return; seen.disconnect(); void findTwins(xs).then((y) => { if (y && was === now) fill(); }); }, { rootMargin: '300px' }); seen.observe(r.el);
    return (el = r.el);
  };
}
