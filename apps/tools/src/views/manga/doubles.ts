// Works that stood in the library twice: what was joined, with a way to take each apart again, and the few pairs that
// are only likely to be one work, to be answered or left. Nothing here has to be done. The same question is asked once when
// a work is added.
import { t } from '../../i18n';
import { back } from '../../router';
import { h, icon, openSheet, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import { joinings, joinWorks, keepBoth, newsSeen, takeApart, tidyDoubles, type Joining } from '../../manga/doubles';
import { libraryEntry, libraryPort } from '../../manga/library';
import { mayShow, onPolicyChange } from '../../manga/policy';
import { onRated } from '../../manga/rating';
import type { LibraryEntry, Work } from '../../manga/types';
import { readSources, sourceNames } from './library';
import { button, counted, cover, iso, libraryCss, num, stateBlock, subPage, titleOf } from './libraryUi';
import { openWork } from './work';

const ASK = 3;
const places = (e: LibraryEntry): string => { const names = [...new Set(e.work.sourceRefs.map((r) => sourceNames().get(r.sourceId)?.name).filter((x): x is string => !!x))]; return names.slice(0, 3).map(iso).join(t('mlComma')) + (names.length > 3 ? ` +${num(names.length - 3)}` : ''); };
const said = (e: LibraryEntry): string => [e.readKeys.length ? t('mlReadN', { n: num(e.readKeys.length) }) : '', places(e)].filter(Boolean).join(' · ');
const half = (e: LibraryEntry, leave?: () => void): HTMLElement => h('button', { type: 'button', class: 'ml-half', onclick: () => { leave?.(); openWork(e.workKey, e.work); } }, cover({ key: e.workKey, work: e.work, title: titleOf(e.work) }), h('span', { class: 'ml-two' }, h('span', { dir: 'auto' }, titleOf(e.work)), h('small', { dir: 'auto' }, [e.work.authors[0], e.work.year ? num(e.work.year) : ''].filter(Boolean).join(' · ')), h('small', { dir: 'auto' }, said(e))));
const seen = (e: LibraryEntry): boolean => mayShow({ ...e.work, mine: true }, 'library');
/** After a work was added: one that the library already had is joined with it, and one that is only likely the same is asked
 *  about, once. (Closed without an answer: it waits on the page of the doubles.) */
export async function askTwin(w: Work): Promise<void> {
  const key = libraryEntry(w)?.workKey; if (!key) return; const { maybe } = await tidyDoubles(); const mine = libraryEntry(w)?.workKey ?? key;
  const pair = maybe.find((p) => p.some((e) => e.workKey === mine) && p.every((e) => libraryPort.get(e.workKey) && seen(e))); if (!pair || document.querySelector('.sheet')) return;
  await readSources(); libraryCss(); const [a, b] = pair; const sh = openSheet(t('mlMaybe'), t('close')); sh.el.classList.add('ml-twin'); sh.body.append(h('div', { class: 'ml-halves' }, half(a, () => sh.close()), half(b, () => sh.close())));
  sh.actions.append(button(t('mlKeepBoth'), () => { sh.close(); const undo = keepBoth(a.workKey, b.workKey); offerUndo(t('mlKept'), undo); void askTwin(w); }, { kind: 'text', id: 'keep' }),
    button(t('mlJoin'), () => { sh.close(); void joinWorks([[a, b].map((e) => libraryPort.get(e.workKey)!)], 'user').then((r) => { if (!r) { toast(t('mlFull'), 'error', 5000); return; } offerUndo(t('mlJoinedOne', { t: iso(titleOf(a.work)) }), r.undo); void askTwin(w); }); }, { kind: 'primary', id: 'join' }));
}
export function render(host: HTMLElement): () => void {
  const page = subPage(host, t('mlDoubles'), 'ml-doubles', '/manga/library'), ask = h('section', { class: 'ml-asks' }), list = h('section', { class: 'ml-joins' }); page.body.append(ask, list); let gone = false, busy = false, more = ASK, maybe: [LibraryEntry, LibraryEntry][] = [], grid: VGridEl<Joining> | null = null; const open = new Set<string>();
  const drawAsk = (): void => {
    const now = maybe.filter((p) => p.every((e) => libraryPort.get(e.workKey) && seen(e))); ask.hidden = !now.length; if (!now.length) { ask.replaceChildren(); return; }
    ask.replaceChildren(h('h3', null, t('mlMaybe'), h('small', null, num(now.length))), ...now.slice(0, more).map((p) => { const [a, b] = p; const away = (): void => { maybe = maybe.filter((x) => x !== p); drawAsk(); }; return h('div', { class: 'ml-ask2', 'data-pair': `${a.workKey} ${b.workKey}` }, h('div', { class: 'ml-halves' }, half(a), half(b)), h('div', { class: 'ml-asks-row' },
      button(t('mlKeepBoth'), () => { const undo = keepBoth(a.workKey, b.workKey); away(); offerUndo(t('mlKept'), () => { undo(); maybe = [p, ...maybe]; drawAsk(); }); }, { kind: 'text', id: 'keep' }), button(t('mlJoin'), () => { if (busy) return; busy = true; void joinWorks([[libraryPort.get(a.workKey)!, libraryPort.get(b.workKey)!]], 'user').finally(() => { busy = false; }).then((r) => { if (!r) { toast(t('mlFull'), 'error', 5000); return; } away(); void draw(); offerUndo(t('mlJoinedOne', { t: iso(titleOf(a.work)) }), async () => { await r.undo(); maybe = [p, ...maybe]; drawAsk(); void draw(); }); }); }, { id: 'join' }))); }),
      ...(now.length > more ? [button(t('mlMoreOf', { n: num(now.length - more) }), () => { more += 6; drawAsk(); }, { kind: 'text', id: 'more' })] : []));
  };
  const card = (j: Joining): HTMLElement => {
    const e = libraryPort.get(j.key)?.work ?? j.main.entry.work, title = titleOf(e), on = open.has(j.id); return h('div', { class: `ml-join${on ? ' on' : ''}`, 'data-key': j.id }, h('button', { type: 'button', class: 'ml-mi', 'aria-expanded': String(on), onclick: () => { if (on) open.delete(j.id); else open.add(j.id); void draw(); } }, cover({ key: j.key, work: e, title }), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, title), h('small', null, t('mlCards', { n: num(j.parts.length + 1) }))), icon(on ? 'chevronUp' : 'chevronDown')),
      on ? h('div', { class: 'ml-parts' }, ...[j.main, ...j.parts].map((p, i) => h('div', { class: 'ml-part' }, cover({ key: p.entry.workKey, work: p.entry.work, title: titleOf(p.entry.work) }), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, titleOf(p.entry.work)), h('small', { dir: 'auto' }, said(p.entry))), i ? button(t('mlNotSame'), () => { if (busy) return; busy = true; void takeApart(j, i - 1).finally(() => { busy = false; }).then((r) => { if (!r) { toast(t('mlFull'), 'error', 5000); return; } void draw(); offerUndo(t('mlApart', { t: iso(titleOf(p.entry.work)) }), async () => { await r.undo(); void draw(); }); }); }, { small: true, id: `apart${i}` }) : null))) : null);
  };
  let first = true; const draw = async (): Promise<void> => {
    const l = await joinings().catch((): Joining[] => []); if (gone) return; if (!l.length) { grid = null; list.replaceChildren(...(ask.hidden ? [stateBlock('layers', t('mlNoDoubles'), t('mlNoDoublesNote'), button(t('back'), () => back('/manga/library')))] : [])); return; }
    const n = l.reduce((x, j) => x + j.parts.length, 0), head = h('h3', null, counted(n, 'mlJoined1', 'mlJoinedN')); if (first && l.length === 1) open.add(l[0].id); first = false; if (grid?.isConnected) { list.querySelector('h3')?.replaceWith(head); grid.vg!.set(l, card); } else { grid = vgrid(l, { cls: 'ml-joinrow', card, estimate: 76 }); list.replaceChildren(head, grid); }
  };
  void (async () => { await readSources(); const r = await tidyDoubles().catch(() => null); if (gone) return; maybe = r?.maybe ?? []; drawAsk(); await draw(); void newsSeen(); })(); const anew = (): void => { drawAsk(); void draw(); }, off = onPolicyChange(anew), unrated = onRated((lists) => { if (lists) anew(); }); const heard = (): void => { void draw(); }; window.addEventListener('kt-manga-lib', heard);
  return () => { gone = true; off(); unrated(); window.removeEventListener('kt-manga-lib', heard); page.end(); };
}
