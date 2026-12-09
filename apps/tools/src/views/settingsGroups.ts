// The Player section of Settings in sub-groups — Playback, Skipping, Decoding, Sound, Subtitles, While playing —: on a
// computer each one is a page of its own (the side rail's, #/settings/player/<sub>); on a phone the section is a short
// list of the groups, one tap goes into one (a single level, a back row on top, remembered), nothing as a wall of chips.
// The player's own preferences (player/panel.ts) are spread among them by what they are about. And the settings
// search's «jump to»: a found row shown in its section and group, scrolled to and lit for a moment.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';

export const PLAYER_SUBS = ['playback', 'skipping', 'decoding', 'sound', 'subtitles', 'while', 'shortcuts'] as const;
export type PlayerSub = typeof PLAYER_SUBS[number];
const KEY = 'kt.settings.playerGroups';
type Kept = { drill?: PlayerSub | '' };
const kept = (): Kept => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Kept; } catch { return {}; } };
const keep = (o: Kept) => { try { localStorage.setItem(KEY, JSON.stringify({ ...kept(), ...o })); } catch { /* full */ } };
export const titleOf = (id: PlayerSub): string => t(({ playback: 'ppPlayback', skipping: 'skipGroup', decoding: 'decodingGroup', sound: 'ppAudio', subtitles: 'ppSubtitles', while: 'playerExtrasGroup', shortcuts: 'scSettings' } as const)[id]);
/** Which sub-group a group of the player's own preferences goes into (by its first key: panel.ts's data-g). */
export const subOfPanelGroup = (g: string): PlayerSub => (g === 'resume' ? 'playback' : g === 'audioLangs' ? 'sound' : g === 'autoSubs' ? 'subtitles' : g === 'hwdec' ? 'decoding' : 'while');

export interface PlayerGroups { el: HTMLElement; add(id: PlayerSub, ...nodes: (Node | null | undefined)[]): void; open(id: PlayerSub): void; refresh(): void; filled(): PlayerSub[] }

/** `go`: a computer's way to a group's page (the rail's; a head clicked by a script goes there too). */
export function playerGroups(pc: boolean, go?: (id: PlayerSub) => void): PlayerGroups {
  const parts = new Map<PlayerSub, { sec: HTMLElement; head: HTMLButtonElement; body: HTMLElement }>();
  const el = h('div', { class: 'set-subs ' + (pc ? 'pc' : 'phone') });
  // (A computer: the group shown, the page chosen in the rail; a phone: the group gone into.)
  let drill: PlayerSub | '' = pc ? '' : kept().drill ?? '';
  const draw = () => {
    for (const [id, p] of parts) {
      const empty = !p.body.childElementCount; p.sec.hidden = empty;
      if (pc) { const on = drill === id; p.sec.hidden = empty || !on; p.sec.classList.toggle('open', on); p.body.hidden = false; continue; }
      const inside = drill === id; p.sec.hidden = empty || (!!drill && !inside); p.sec.classList.toggle('open', inside); p.body.hidden = !inside;
      p.head.setAttribute('aria-expanded', String(inside));
      // (A row into the group: its name, then the chevron at the end; inside: the back chevron first. Mirrored in RTL.)
      p.head.replaceChildren(...(inside ? [icon('chevronLeft'), h('span', { class: 'grow' }, titleOf(id))] : [h('span', { class: 'grow' }, titleOf(id)), icon('chevronRight')]));
      p.head.setAttribute('aria-label', inside ? `${t('back')} — ${titleOf(id)}` : titleOf(id));
    }
    el.dataset.drill = drill;
  };
  for (const id of PLAYER_SUBS) {
    const head = h('button', { type: 'button', class: 'set-sub-head', 'data-sub': id }, icon('chevronDown'), h('span', { class: 'grow' }, titleOf(id))) as HTMLButtonElement;
    const body = h('div', { class: 'set-sub-body' });
    const sec = h('section', { class: 'set-sub', 'data-sub': id }, head, body);
    head.addEventListener('click', () => {
      if (el.classList.contains('searching')) return;
      if (pc) { if (go) go(id); else openIt(id); return; }
      drill = drill === id ? '' : id; keep({ drill }); requestAnimationFrame(() => parts.get(id)?.head.scrollIntoView({ block: drill ? 'start' : 'nearest' }));
      draw();
    });
    parts.set(id, { sec, head, body }); el.append(sec);
  }
  const openIt = (id: PlayerSub) => { drill = id; if (!pc) keep({ drill }); draw(); };
  draw(); Object.assign(el, { __refresh: draw, __open: pc && go ? go : openIt });
  return {
    el,
    add(id, ...nodes) { const p = parts.get(id)!; for (const n of nodes) if (n) p.body.append(n); draw(); },
    open: openIt,
    refresh: draw,
    filled: () => PLAYER_SUBS.filter((id) => parts.get(id)!.body.childElementCount > 0),
  };
}

/** While a search is typed: every group's rows filtered, the groups with a hit shown open, the others hidden.
 *  `q` '' puts the groups back as they were. True when anything matched. */
export function searchSubs(el: HTMLElement, q: string, rowHit: (r: HTMLElement) => boolean): boolean {
  el.classList.toggle('searching', !!q); let any = false;
  for (const sec of Array.from(el.querySelectorAll<HTMLElement>(':scope > .set-sub'))) {
    const body = sec.querySelector<HTMLElement>(':scope > .set-sub-body')!; const rows = Array.from(body.children) as HTMLElement[];
    if (!q) { rows.forEach((r) => { r.hidden = false; }); sec.classList.remove('found'); continue; }
    const titleHit = rowHit(sec.querySelector<HTMLElement>(':scope > .set-sub-head')!);
    let hit = false; for (const r of rows) { const on = titleHit || rowHit(r); r.hidden = !on; hit ||= on; }
    sec.classList.toggle('found', hit); sec.hidden = !hit; body.hidden = !hit; any ||= hit;
  }
  if (!q) (el as HTMLElement & { __refresh?: () => void }).__refresh?.();
  return any;
}

/** The rows a search finds, for the «jump to» list: the deepest rows whose words hold `q`, at most `max`. */
export function foundRows(root: HTMLElement, q: string, max = 12): HTMLElement[] {
  const all = Array.from(root.querySelectorAll<HTMLElement>('.card .row, .card .switch-row, .card label.field, .card .field, .card .addon-row'));
  const hits = all.filter((r) => (r.textContent ?? '').toLowerCase().includes(q));
  return hits.filter((r) => !hits.some((o) => o !== r && r.contains(o))).slice(0, max);
}
/** A row's own words (its label, not its hint or its control's). */
export function rowLabel(r: HTMLElement): string {
  const lab = r.querySelector<HTMLElement>(':scope > span, :scope > .label, :scope > b, :scope > .grow > b') ?? r;
  const own = Array.from(lab.childNodes).filter((n) => n.nodeType === Node.TEXT_NODE).map((n) => n.textContent ?? '').join('').trim();
  return (own || (lab.textContent ?? '')).trim().replace(/\s+/g, ' ').slice(0, 80);
}
/** A row lit for a moment after a jump (a computer: a short glow in the accent colour). */
export function lightUp(r: HTMLElement): void {
  const [cls, ms] = document.documentElement.classList.contains('pc') ? ['kset-jumped', 1400] : ['settings-hit', 2400];
  r.classList.remove(cls); void r.offsetWidth; r.classList.add(cls);
  window.setTimeout(() => r.classList.remove(cls), ms);
}
