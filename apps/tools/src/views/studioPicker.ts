// The filters' studio list: AniList's studios, the best liked first, narrowed as you type (accents and case aside),
// with any studio AniList finds by that name added under them; several can be ticked. Animation studios and
// producers can be shown apart.
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import * as al from '../anilist';
import { fold as foldAr } from '../util/arNorm';
import { failBlock, slowFault, reasonOf, SLOW_MS } from './animeNet';

type Pick = { id: number; name: string };
const fold = (s: string) => foldAr(s).replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export function studioPicker(chosen: Pick[], done: (picked: Pick[]) => void): void {
  const picked = new Map(chosen.map((s) => [s.id, s]));
  // (Closed, nothing more is asked for: the rest of the list, a name being looked up.)
  const ctl = new AbortController(); const sh = openSheet(t('dcStudios'), t('close'), { stack: true, onClose: () => ctl.abort() }); sh.el.classList.add('studio-picker');
  const q = h('input', { type: 'search', class: 'search-input', placeholder: t('animeStudioSearch'), autocomplete: 'off' }) as HTMLInputElement;
  let kind: 'all' | 'anim' | 'prod' = 'all';
  const kinds = h('div', { class: 'chip-row wrap' });
  const drawKinds = () => kinds.replaceChildren(...([['all', t('animeAny')], ['anim', t('dcAnimationStudio')], ['prod', t('dcProducer')]] as const).map(([k, l]) => h('button', { type: 'button', class: 'chip small' + (kind === k ? ' on' : ''), onclick: () => { kind = k; drawKinds(); draw(); } }, l)));
  const count = h('small', { class: 'src sp-count' });
  const list = h('div', { class: 'sp-list', role: 'listbox', 'aria-multiselectable': 'true' }, h('div', { class: 'center' }, h('div', { class: 'spinner' })));
  let all: al.StudioEntry[] = []; let state: 'wait' | 'ok' | HTMLElement = 'wait'; let found: al.StudioEntry[] = []; let asked = ''; let lost: HTMLElement | null = null;
  const row = (s: Pick & { animation?: boolean; favourites?: number }) => {
    const on = picked.has(s.id);
    return h('button', { type: 'button', class: 'sp-row' + (on ? ' on' : ''), role: 'option', 'aria-selected': String(on), onclick: () => { if (picked.has(s.id)) picked.delete(s.id); else picked.set(s.id, { id: s.id, name: s.name }); draw(); } },
      h('span', { class: 'sp-box' }, on ? icon('check') : null), h('span', { class: 'sp-name', dir: 'auto' }, s.name),
      h('small', { class: 'src' }, [s.animation === undefined ? '' : s.animation ? t('dcAnimationStudio') : t('dcProducer'), s.favourites ? `♥ ${localDigits(s.favourites)}` : ''].filter(Boolean).join(' · ')));
  };
  const draw = () => {
    const needle = fold(q.value); const fits = (s: al.StudioEntry) => (kind === 'all' || (kind === 'anim') === s.animation) && (!needle || fold(s.name).includes(needle));
    const seen = new Set<number>(); const rows: HTMLElement[] = [];
    // (The ticked ones first, then the list's, then what AniList found by the name that the list lacks.)
    for (const s of picked.values()) { seen.add(s.id); const e = all.find((x) => x.id === s.id) ?? found.find((x) => x.id === s.id); rows.push(row({ ...s, animation: e?.animation, favourites: e?.favourites })); }
    for (const s of [...all, ...found]) { if (seen.has(s.id) || !fits(s)) continue; seen.add(s.id); rows.push(row(s)); if (rows.length > 300) break; }
    if (lost && needle) rows.push(lost);
    list.replaceChildren(...(rows.length ? rows : [state === 'ok' ? h('p', { class: 'empty small' }, t('noResults')) : state === 'wait' ? h('div', { class: 'center' }, h('div', { class: 'spinner' })) : state]));
    count.textContent = picked.size ? t('spChosen', { n: localDigits(picked.size) }) : '';
    clear.hidden = !picked.size;
  };
  let timer = 0;
  // (A name AniList is asked for: one that failed says why under what the list has, and can be asked again.)
  const look = (s: string) => {
    asked = s; lost = null; void al.searchStudios(s, { signal: ctl.signal, prio: 1 }).then((ss) => { if (q.value.trim() !== s) return; found = ss.map((x) => ({ id: x.id, name: x.name, animation: x.animation, favourites: x.favourites ?? 0 })); draw(); }, (e) => {
      if (asked === s) asked = ''; if (ctl.signal.aborted || q.value.trim() !== s) return;
      lost = h('div', { class: 'al-part-fail' }, h('p', { class: 'hint', dir: 'auto' }, reasonOf(e)), h('button', { type: 'button', class: 'btn tonal net-btn', onclick: () => { look(s); draw(); } }, icon('refresh'), t('animeNetRetry'))); draw(); });
  };
  q.addEventListener('input', () => { lost = null; draw(); window.clearTimeout(timer); const s = q.value.trim(); if (s.length < 2 || s === asked) return; timer = window.setTimeout(() => look(s), 400); });
  const clear = h('button', { type: 'button', class: 'btn text', hidden: true, onclick: () => { picked.clear(); draw(); } }, t('clearAll'));
  sh.body.append(q, kinds, count, list);
  sh.actions.append(clear, h('button', { type: 'button', class: 'btn primary', onclick: () => { sh.close(); done([...picked.values()]); } }, icon('check'), t('done')));
  drawKinds(); draw();
  // (The list that failed, or is late behind a busy AniList, says so with «Try again»; a late answer still takes its place.)
  const ask = () => {
    state = 'wait'; draw(); let ended = false;
    const say = (e: unknown) => { state = failBlock(e, ask); if (!all.length) draw(); };
    let waits = false; const take = (v: al.StudioEntry[]) => { if (ctl.signal.aborted) return; const at = list.scrollTop; all = v; state = 'ok'; draw(); list.scrollTop = at; };
    window.setTimeout(() => { if (!ended && !ctl.signal.aborted) say(slowFault(waits)); }, al.scaled(SLOW_MS));
    void al.studioList({ signal: ctl.signal, onWait: (n) => { waits = n > 0; }, more: take }).then((v) => { ended = true; take(v); }).catch((e) => { ended = true; if (!ctl.signal.aborted) say(e); });
  };
  ask();
  setTimeout(() => q.focus(), 80);
}
