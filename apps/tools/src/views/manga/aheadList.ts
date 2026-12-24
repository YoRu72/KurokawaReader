// The short list under the search field (manga/typeAhead.ts says what stands in it): the search itself first, then his
// works with their covers, his last searches, tags, people and extensions. A finger, the wheel or the arrow keys on it say
// that he is choosing from it: then it stays until he does, or types on. Its covers are the copies on the device; where
// there is none the plate of the work's colour stands.
import { getLang, t } from '../../i18n';
import { h, icon } from '../../ui/dom';
import { coverBlob } from '../../manga/coverOf';
import { chosenCover } from '../../manga/coverSet';
import { ownCopy } from '../../manga/covers';
import { infoOf } from '../../manga/known';
import type { MangaQuery } from '../../manga/query';
import type { Ahead } from '../../manga/typeAhead';
import type { Work } from '../../manga/types';
import { fold } from '../../util/arNorm';
import { langName } from './extUi';
import { openPerson } from './person';
import { art, facts, iso, kindOf, num, titleOf } from './ui';
import { openWork } from './work';

export interface AheadList { el: HTMLElement; show(text: string, rows: readonly Ahead[]): void; hide(): void; stop(): void }
export interface AheadActs { input: HTMLInputElement; /** The search as it is typed. */ run(): void; use(q: MangaQuery): void; tag(id: string): void; source(ids: string[]): void; /** He is choosing from it. */ held(): void }
export function aheadList(o: AheadActs): AheadList {
  const el = h('div', { class: 'mgs-ahead', role: 'group', 'aria-label': t('search'), hidden: true }), had = new Map<string, HTMLElement>(), urls: string[] = []; let gone = false;
  /** The copy that is here, and only where it may be seen as it is. */
  const pic = (w: Work, lib: boolean): HTMLElement => {
    const box = art(undefined, w.key, 'mgs-ah-art'); void (async () => {
      const from = (await infoOf(w.key).catch(() => undefined))?.cover ?? chosenCover({ key: w.key, ids: {} })?.url, any = await coverBlob({ key: w.key, work: w, lib }, 'notify'), b = (any && from && (await ownCopy(w.key, from))) || any; if (!b || gone) return;
      const src = URL.createObjectURL(b); urls.push(src); box.append(h('img', { src, alt: '', draggable: 'false', decoding: 'async' })); box.classList.add('in');
    })().catch(() => undefined); return box;
  };
  const row = (kind: string, face: Node, name: string, sub: string, end: Node | string | null, run: () => void): HTMLElement => h('button', { type: 'button', class: 'mgs-ah', 'data-kind': kind, onclick: run }, h('span', { class: 'mgs-ah-face' }, face), h('span', { class: 'mgs-ah-text' }, h('b', { dir: 'auto' }, name), sub ? h('small', { dir: 'auto' }, sub) : null), end ? h('span', { class: 'mgs-ah-end' }, end) : null);
  const draw = (x: Ahead): HTMLElement => {
    if (x.kind === 'work') { const w = x.work, name = titleOf(w), mine = x.lib ? icon('bookmark') : null; if (mine) { mine.setAttribute('role', 'img'); mine.setAttribute('aria-label', t('mfInLibrary')); } return row(x.kind, pic(w, x.lib), name, facts(fold(x.by) !== fold(name) && iso(x.by), kindOf(w), w.year && num(String(w.year))), mine, () => openWork(w.key, w)); }
    if (x.kind === 'search') return row(x.kind, icon('history'), x.label, '', null, () => o.use(x.query));
    if (x.kind === 'tag') return row(x.kind, icon('tag'), x.name, x.by && fold(x.by) !== fold(x.name) ? x.by : '', t('mgsIsTag'), () => o.tag(x.id));
    if (x.kind === 'person') return row(x.kind, icon('user'), x.name, x.other ?? '', t('mgsIsPerson'), () => openPerson({ name: x.name, ...(x.key ? { key: x.key } : {}) }));
    return row(x.kind, icon('puzzle'), x.name, x.langs.slice(0, 3).map((l) => langName(l)).join(t('listSep')), t('mgsIsExt'), () => o.source(x.ids));
  };
  const keyOf = (x: Ahead): string => `${getLang()} ${x.kind} ${x.kind === 'work' ? `${x.work.key} ${x.by} ${Number(x.lib)}` : x.kind === 'tag' ? `${x.id} ${x.by ?? ''}` : x.kind === 'person' ? `${x.key ?? ''} ${x.name} ${x.other ?? ''}` : x.kind === 'source' ? x.ids.join() : x.label}`;
  const rows = (): HTMLElement[] => [...el.querySelectorAll<HTMLElement>('.mgs-ah')], step = (e: KeyboardEvent, i: number): void => { e.preventDefault(); o.held(); const l = rows(); if (i < 0) o.input.focus(); else l[Math.min(i, l.length - 1)]?.focus(); };
  // (The field keeps the focus, and a phone its keyboard, while he taps here.)
  el.addEventListener('mousedown', (e) => e.preventDefault()); for (const k of ['pointerdown', 'wheel']) el.addEventListener(k, () => o.held(), { passive: true });
  el.addEventListener('keydown', (e) => { const i = rows().indexOf(document.activeElement as HTMLElement); if (e.key === 'ArrowDown') step(e, i + 1); else if (e.key === 'ArrowUp') step(e, i - 1); else if (e.key === 'Escape') { e.stopPropagation(); step(e, -1); } });
  const down = (e: KeyboardEvent): void => { if (e.key === 'ArrowDown' && !el.hidden && !e.isComposing) step(e, 0); }; o.input.addEventListener('keydown', down);
  return {
    el,
    show(text, list) {
      el.hidden = false; const go = row('run', icon('search'), t('bwSearchFor', { q: iso(text) }), '', null, o.run);
      el.replaceChildren(go, ...list.map((x) => { const k = keyOf(x); let r = had.get(k); if (!r) had.set(k, (r = draw(x))); return r; }));
    },
    hide() { el.hidden = true; el.replaceChildren(); if (had.size > 80) had.clear(); },
    stop() { gone = true; had.clear(); o.input.removeEventListener('keydown', down); for (const u of urls) URL.revokeObjectURL(u); },
  };
}
