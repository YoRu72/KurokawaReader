// The openings and endings on a show's page, and those of one episode in its sheet: the song, who sings it and the
// episodes it plays in, as text; a tap copies the song's name. What gives the story away waits for a tap, what is for
// adults is there only while those are on. Asked for when the card comes near the screen, and left out when there are
// none or nobody could say.
import { h, icon, toast } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { getSettings } from '../settings';
import { themesOf, infoOn, type Theme } from '../anime/info/index';
import { allowed, isDub, joined, themesAt } from '../anime/info/animethemes';
import { skeletonRows } from '../ui/cards';
import { hintOf } from './animeInfo';
import type { Anime } from '../anilist';

/** Runs `go` once, when the element comes near the screen. (The margin counts against the box the page scrolls in —
 *  found once the element is on the page —: against the window it would be clipped away by that box, and the part would
 *  be asked for only once already on screen, showing its placeholder every time.) */
export function whenNear(el: HTMLElement, signal: AbortSignal, go: () => void, margin = 300): void {
  let io: IntersectionObserver | null = null; let done = false;
  const watch = (): void => {
    if (signal.aborted || done) return;
    if (!el.isConnected) { setTimeout(watch, 400); return; } // (not on the page yet, or left off it by «Arrange this page»)
    let root: HTMLElement | null = el.parentElement; while (root && !/(auto|scroll)/.test(getComputedStyle(root).overflowY)) root = root.parentElement;
    io = new IntersectionObserver((es) => { if (done || !es.some((x) => x.isIntersecting)) return; done = true; io?.disconnect(); go(); }, { root, rootMargin: `${margin}px 0px` });
    io.observe(el);
  };
  requestAnimationFrame(watch); signal.addEventListener('abort', () => io?.disconnect(), { once: true });
}

const label = (x: Theme): string => (x.k === 'OP' ? (x.n ? t('thOp', { n: localDigits(x.n) }) : t('thOp0')) : x.n ? t('thEd', { n: localDigits(x.n) }) : t('thEd0'));
const version = (x: Theme): string => (!x.g ? '' : /^EN$/i.test(x.g) ? t('thDub') : /^TV$/i.test(x.g) ? t('thTv') : x.gn ?? x.g);
/** «Episodes 1–14, 16–27», each span read from left to right in every language. */
function episodes(rs: string[]): string {
  const ss = joined(rs); if (!ss.length) return ''; const n = (x: number) => localDigits(x, 'prose');
  // (Still going on: «From episode 14»; from the first one on it needs no saying.)
  if (ss.length === 1 && ss[0][1] === Infinity) return ss[0][0] <= 1 ? '' : t('thFrom', { n: n(ss[0][0]) });
  const text = ss.map(([a, b]) => (a === b ? n(a) : b === Infinity ? `\u2066${n(a)}+\u2069` : `\u2066${n(a)}–${n(b)}\u2069`)).join(getLang() === 'ar' ? '، ' : getLang() === 'ja' || getLang() === 'zh' ? '、' : ', ');
  return t(ss.length === 1 && ss[0][0] === ss[0][1] ? 'thEp1' : 'thEps', { r: text });
}
const facts = (xs: string[]): HTMLElement => h('small', { class: 'src' }, ...xs.filter(Boolean).flatMap((x, i) => [...(i ? [' · '] : []), h('bdi', null, x)]));
function row(x: Theme, lines: string[]): HTMLElement {
  const by = x.by.join(', '); const said = by ? `${x.song} – ${by}` : x.song;
  return h('button', { type: 'button', class: 'th-song', title: t('copy'), onclick: () => { void navigator.clipboard?.writeText(said).then(() => toast(t('copied')), () => undefined); } },
    h('span', { class: 'grow' }, h('span', { class: 'th-song-t' }, h('b', { dir: 'auto' }, x.song), by ? h('span', { dir: 'auto' }, by) : null), facts(lines)), icon('copy'));
}

const FIRST = 3;
/** The page's card. Null when the reader does not want it. */
export function themesCard(a: Anime, signal: AbortSignal): HTMLElement | null {
  if (!infoOn('themes')) return null; const adult = !!getSettings().animeAdult;
  const box = h('div', { class: 'th-songs' }, skeletonRows(2)); const sec = h('section', { class: 'card anime-themes' }, h('h3', null, t('alThemes')), box);
  let all = false; let told = false; let xs: Theme[] = [];
  const draw = (): void => {
    // (The show's own first, its dubs' and other cuts' after them; one that is a spoiler in every episode waits.)
    const mine = xs.filter((x) => told || !x.e.every((v) => v.s)).sort((x, y) => Number(isDub(x)) - Number(isDub(y))); const hid = xs.reduce((n, x) => n + x.e.filter((v) => v.s).length, 0);
    const col = (k: Theme['k']): HTMLElement | null => { const own = mine.filter((x) => x.k === k); if (!own.length) return null; return h('div', { class: 'th-col' }, ...(all ? own : own.slice(0, FIRST)).map((x) => row(x, [label(x), version(x), episodes(x.e.filter((v) => told || !v.s).map((v) => v.r))]))); };
    const cut = !all && (['OP', 'ED'] as const).some((k) => mine.filter((x) => x.k === k).length > FIRST);
    const parts: (HTMLElement | null)[] = [h('div', { class: 'th-cols2' }, ...[col('OP'), col('ED')].filter((x) => !!x)),
      cut || (hid && !told) ? h('div', { class: 'th-song-acts' },
        cut ? h('button', { type: 'button', class: 'btn text th-all', onclick: () => { all = true; draw(); } }, t('showAllN', { n: localDigits(mine.length) })) : null,
        hid && !told ? h('button', { type: 'button', class: 'btn text th-spoil', onclick: () => { told = true; draw(); } }, icon('eye'), t('thSpoil', { n: localDigits(hid) })) : null) : null]; box.replaceChildren(...parts.filter((x) => !!x));
  };
  whenNear(sec, signal, () => void themesOf(a.id, hintOf(a)).then((v) => { if (signal.aborted) return; xs = allowed(v ?? [], adult); if (xs.length) draw(); else sec.hidden = true; }).catch(() => { sec.hidden = true; }), 600);
  return sec;
}
/** What opens and closes one episode, for the foot of its sheet: empty until it is known, and when nothing is. */
export function themesHere(a: Anime, ep: number): HTMLElement {
  const box = h('div', { class: 'ep-songs', hidden: true });
  void themesOf(a.id, hintOf(a)).then((v) => {
    const here = themesAt(allowed(v ?? [], !!getSettings().animeAdult), ep); if (!here.length) return; box.hidden = false;
    box.append(...here.map(({ x, s }) => {
      const el = row(x, [label(x), version(x)]); if (!s) return el;
      const hide = h('button', { type: 'button', class: 'th-song hid' }, h('span', { class: 'grow' }, h('span', { class: 'th-song-t' }, h('b', null, label(x))), facts([t('alSpoilerTap')])), icon('eye')); hide.addEventListener('click', () => { hide.replaceWith(el); el.focus(); }, { once: true }); return hide;
    }));
  }).catch(() => undefined);
  return box;
}
