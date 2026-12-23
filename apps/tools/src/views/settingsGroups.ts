// The Player section of Settings in sub-groups — another player's settings panel: Appearance, Layout, Seek bar, Gestures &
// mouse, Controls, Playback, Skipping, Up next, Chapters, Subtitles, Sound, Video & decoder, Recovery & stats —, each one
// a page of its own (the rail's, #/settings/player/<sub>; on a phone listed in the Playback band). The player's own
// preferences (player/panel.ts) are spread among them by what they are about. And the settings search's «jump to»: a
// found row shown on its page, scrolled to and lit for a moment. (The keys are a section of their own: Settings →
// Shortcuts.)
import { h } from '../ui/dom';
import { t } from '../i18n';
import { fold } from '../util/arNorm';
import { fuzzyScore } from '../util/fuzzy';

export const PLAYER_SUBS = ['appearance', 'layout', 'seekbar', 'gestures', 'controls', 'playback', 'skipping', 'upnext', 'chapters', 'subtitles', 'sound', 'decoding', 'recovery'] as const;
export type PlayerSub = typeof PLAYER_SUBS[number];
export const titleOf = (id: PlayerSub): string => t(({ appearance: 'ppAppearance', layout: 'ppLayout', seekbar: 'setSeekBar', gestures: 'setGesturesMouse', controls: 'ppControls', playback: 'ppPlayback', skipping: 'skipGroup', upnext: 'setUpNext', chapters: 'setChapters', subtitles: 'ppSubtitles', sound: 'ppAudio', decoding: 'setVideoDecoder', recovery: 'setRecoveryStats' } as const)[id]);
/** Which sub-group a group of the player's own preferences goes into (by its first key: panel.ts's data-g). */
export const subOfPanelGroup = (g: string): PlayerSub => (({ accent: 'appearance', fsClock: 'appearance', bar: 'layout', seekStyle: 'seekbar', doubleTapSeek: 'gestures', controlsTimeout: 'controls', skipSilence: 'skipping', resume: 'playback', chapterMarks: 'chapters', subSize: 'subtitles', audioLangs: 'sound', hwdec: 'decoding', aspect: 'decoding', recoverBlack: 'recovery' } as Record<string, PlayerSub>)[g] ?? 'controls');

export interface PlayerGroups { el: HTMLElement; add(id: PlayerSub, ...nodes: (Node | null | undefined)[]): void; open(id: PlayerSub): void; refresh(): void; filled(): PlayerSub[] }

/** `go`: the way to a group's page (the rail's; a head clicked by a script goes there too). */
export function playerGroups(go?: (id: PlayerSub) => void): PlayerGroups {
  const parts = new Map<PlayerSub, { sec: HTMLElement; body: HTMLElement }>();
  const el = h('div', { class: 'set-subs' });
  // (The group shown: the page chosen.)
  let shown: PlayerSub | '' = '';
  const draw = () => { for (const [id, p] of parts) { const on = shown === id; p.sec.hidden = !p.body.childElementCount || !on; p.sec.classList.toggle('open', on); } };
  const openIt = (id: PlayerSub) => { shown = id; draw(); };
  for (const id of PLAYER_SUBS) {
    const head = h('button', { type: 'button', class: 'set-sub-head', 'data-sub': id, tabindex: '-1', onclick: () => (go ?? openIt)(id) }, titleOf(id));
    const body = h('div', { class: 'set-sub-body' });
    const sec = h('section', { class: 'set-sub', 'data-sub': id }, head, body);
    parts.set(id, { sec, body }); el.append(sec);
  }
  draw(); Object.assign(el, { __open: go ?? openIt });
  return {
    el,
    add(id, ...nodes) { const p = parts.get(id)!; for (const n of nodes) if (n) p.body.append(n); draw(); },
    open: openIt,
    refresh: draw,
    filled: () => PLAYER_SUBS.filter((id) => parts.get(id)!.body.childElementCount > 0),
  };
}

/** The rows a search finds, for the «jump to» list: the deepest rows that match `q` (folded: util/arNorm.ts), the best
 *  match first (util/fuzzy.ts: a typo or an abbreviation still finds a row), at most `max`. */
export function foundRows(root: HTMLElement, q: string, max = 12): HTMLElement[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>('.card .row, .card .switch-row, .card label.field, .card .field, .card .addon-row'));
  // (A row's own words, and the other words it is looked for by — Harbor's search keywords: «font pair», «upload font» …
  // — matched loosely; its hint and its control's words only as a plain piece of text, ranked below.)
  const scored = all.map((r) => {
    const own = fold(`${rowLabel(r)} ${r.dataset.keys ?? ''}`); const whole = fold(`${r.textContent ?? ''} ${r.dataset.keys ?? ''}`);
    return { r, s: Math.max(fuzzyScore(q, own), whole.includes(q) ? 300 : -1) };
  }).filter((x) => x.s > 0);
  const hits = scored.map((x) => x.r);
  return scored.filter((x) => !hits.some((o) => o !== x.r && x.r.contains(o))).sort((a, b) => b.s - a.s).map((x) => x.r).slice(0, max);
}
/** A row's own words (its label, not its hint or its control's). */
export function rowLabel(r: HTMLElement): string {
  const lab = r.querySelector<HTMLElement>(':scope > span, :scope > .label, :scope > b, :scope > .grow > b') ?? r;
  const own = Array.from(lab.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('').trim();
  return (own || (lab.textContent ?? '')).trim().replace(/\s+/g, ' ').slice(0, 80);
}
/** A row lit for a moment after a jump: a short glow in the accent colour. */
export function lightUp(r: HTMLElement): void {
  r.classList.remove('kset-jumped'); void r.offsetWidth; r.classList.add('kset-jumped');
  window.setTimeout(() => r.classList.remove('kset-jumped'), 1400);
}
