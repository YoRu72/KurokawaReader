// (S4b) A phone's Tracks tab, as the computer's subtitle panel (pc/subPanel.ts): each added subtitle's match to this
// video in percent (releaseMatch.ts rankByRelease; the file's own need no judging), «Better match · Use it» when
// another fits better than the one on, and the filters All / Embedded / External and HI/SDH / Forced — kept while the
// app runs. Rows that a filter hides are hidden, not dropped, so the list's own redraws keep working.
import { h } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { rankByRelease, bestMatch, type ReleaseTags } from '../subs/releaseMatch';
import type { Slot } from './subSelect';

export interface TrackItem { el: HTMLElement; slot: Slot; /** Its file name or label, what is read. */ text: string; external: boolean; forced: boolean; sdh: boolean; on: boolean; synced?: boolean }
type Source = 'all' | 'embedded' | 'external';
const state: { source: Source; hideHI: boolean; forcedOnly: boolean } = { source: 'all', hideHI: false, forcedOnly: false };
const idOf = (s: Slot) => `${s.k}:${s.id}`;

/** Which rows the filters keep (pure). */
export function keeps(x: Pick<TrackItem, 'external' | 'forced' | 'sdh'>, f: { source: Source; hideHI: boolean; forcedOnly: boolean } = state): boolean {
  return !(f.source === 'embedded' && x.external) && !(f.source === 'external' && !x.external) && !(f.hideHI && x.sdh) && !(f.forcedOnly && !x.forced);
}

/** Marks the rows, hides what the filters leave out; returns the filter bar and the «Better match» line to put above
 *  the list (none when there is nothing to choose between). */
export function decorate(items: TrackItem[], stream: ReleaseTags | null, pick: (s: Slot) => void, redraw: () => void): HTMLElement[] {
  const mt = items.map((x) => ({ id: idOf(x.slot), text: x.text, external: x.external, synced: x.synced }));
  const verdicts = new Map(rankByRelease(mt, stream).map((v) => [v.id, v]));
  for (const x of items) {
    const v = verdicts.get(idOf(x.slot)); const pct = v?.percent;
    if (x.external) {
      const est = h('span', { class: 'kt-subest' + (pct === undefined ? ' mute' : pct >= 90 ? ' acc' : pct >= 70 ? '' : ' mute'), dir: 'ltr', title: `${t('psMatch')}: ${pct === undefined ? t('psUnknown') : `${localDigits(pct)}%`}`, 'aria-label': `${t('psMatch')}: ${pct === undefined ? t('psUnknown') : `${localDigits(pct)}%`}` }, pct === undefined ? '—' : `${localDigits(pct)}%`);
      const sw = x.el.querySelector('.kt-sub2nd') ?? x.el.querySelector('input'); sw?.before(est);
    }
    x.el.hidden = !keeps(x);
  }
  // (a heading whose rows are all hidden goes with them)
  const parent = items[0]?.el.parentElement;
  if (parent) for (const hd of parent.querySelectorAll<HTMLElement>('.kt-subhead')) { let n = hd.nextElementSibling as HTMLElement | null; let any = false; while (n && !n.classList.contains('kt-subhead')) { if (!n.hidden) any = true; n = n.nextElementSibling as HTMLElement | null; } hd.hidden = !any; }
  if (items.length < 2) return [];
  const out: HTMLElement[] = [];
  const n = (s: Source) => items.filter((x) => s === 'all' || (s === 'external') === x.external).length;
  const tab = (s: Source, label: string) => h('button', { type: 'button', class: 'kt-subfilt' + (state.source === s ? ' on' : ''), 'aria-pressed': String(state.source === s), disabled: !n(s) && s !== 'all', dataset: { f: s }, onclick: () => { state.source = s; redraw(); } }, h('span', null, label), h('small', { dir: 'ltr' }, localDigits(n(s))));
  const chip = (k: 'hideHI' | 'forcedOnly', label: string, on: boolean) => h('button', { type: 'button', class: 'kt-subfilt chip' + (on ? ' on' : ''), 'aria-pressed': String(on), dataset: { f: k }, onclick: () => { state[k] = !state[k]; redraw(); } }, label);
  out.push(h('div', { class: 'kt-subfilters', role: 'group', 'aria-label': t('subTabTracks') }, tab('all', t('psAll')), tab('embedded', t('psEmbedded')), tab('external', t('psExternal')),
    chip('hideHI', t('clsHIShort'), !state.hideHI), chip('forcedOnly', t('clsForced'), state.forcedOnly)));
  const best = bestMatch(mt, stream); const better = best ? items.find((x) => idOf(x.slot) === best.id && !x.on) : undefined;
  if (better) out.push(h('div', { class: 'kt-subbetter', role: 'status' }, h('span', { class: 'grow', dir: 'auto' }, h('b', null, t('psBetterMatch')), ' · ', better.text), h('button', { type: 'button', class: 'btn tonal small kt-subbetter-use', onclick: () => pick(better.slot) }, t('psUseIt'))));
  if (!items.some((x) => !x.el.hidden)) out.push(h('p', { class: 'hint kt-subnofilter', dir: 'auto' }, t('psNoFilterMatch')));
  return out;
}
