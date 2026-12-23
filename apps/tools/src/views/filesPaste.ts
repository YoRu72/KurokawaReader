// What stands between «Paste» and the job (loaded with the first of them): the names already taken in the folder, told in
// one sheet before anything is copied — an answer for all, or one for each —, and the clipboard's own list, where an item
// can be taken off again.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, formatBytes, formatDate, localDigits } from '../i18n';
import { newer, clipFolders, type Answer, type Clash, type Clip, type Item, type Plan } from './filesGather';
import { nameEl } from './files';
import { pageStyles } from './filesPages';

const base = (p: string): string => p.replace(/\/+$/, '').split('/').pop() || p;
const MOST = 200;
/** The question asked once; null when it was closed: nothing is copied then. */
export function askClashes(list: Clash[], o: { name: string; all: number; icon(e: Item): HTMLElement; move: boolean }): Promise<Plan | null> {
  pageStyles();
  return new Promise((done) => {
    let told = false; const tell = (p: Plan | null) => { if (told) return; told = true; done(p); };
    const sh = openSheet(t('fpClashTitle'), t('cancel'), { stack: !!document.querySelector('.sheet'), onClose: () => tell(null) }); sh.el.classList.add('fx-clash');
    const give = (p: Plan) => { tell(p); sh.close(); };
    const each: Record<string, Answer> = {}; const fresher = list.filter((c) => !c.merge && newer(c.from, c.to) === 'from').length; const one = list.length === 1;
    // (Which of the two is the newer is said in words beside its date, not by colour.)
    const side = (label: string, e: Item, isNew: boolean) => h('span', { class: 'fx-side' + (isNew ? ' new' : '') }, h('small', null, label), h('bdi', null, e.dir ? t('filesAFolder') : formatBytes(Math.max(0, e.size))), e.mtime > 0 ? h('bdi', null, formatDate(e.mtime)) : null, isNew ? h('em', null, t('fpNewerTag')) : null);
    const row = (c: Clash, pick: boolean): HTMLElement => {
      const w = newer(c.from, c.to); const opts = ([['keep', t('keepBoth')], ['replace', t('replace')], ['skip', t('skip')]] as [Answer, string][]).map(([v, label]) => h('button', { type: 'button', role: 'radio', 'aria-checked': String((each[c.to.path] ?? 'keep') === v), 'data-v': v, onclick: (ev: Event) => { each[c.to.path] = v; for (const b of (ev.currentTarget as HTMLElement).parentElement!.children) b.setAttribute('aria-checked', String(b === ev.currentTarget)); } }, label));
      return h('li', { class: 'fx-clash-row' }, h('div', { class: 'fx-clash-head' }, o.icon(c.from), nameEl(c.from.name)), c.merge ? h('small', { class: 'src' }, t('fpMerge')) : h('div', { class: 'fx-sides' }, side(t('filesIncoming'), c.from, w === 'from'), side(t('filesExisting'), c.to, w === 'to')), pick ? h('div', { class: 'fx-seg', role: 'radiogroup', 'aria-label': c.from.name }, ...opts) : null);
    };
    const quick = (ic: string, label: string, sub: string, p: Plan, cls = '') => h('button', { type: 'button', class: `fx-answer ${cls}`, onclick: () => give(p) }, h('span', { class: 'fx-ic' }, icon(ic)), h('span', { class: 'grow' }, h('b', null, label), h('small', null, sub)));
    const answers = h('div', { class: 'fx-answers' }, quick('copy', t('keepBoth'), t('fpKeepSub'), { all: 'keep' }), quick('swap', t('replace'), t('fpReplaceSub'), { all: 'replace' }, 'hard'),
      ...(fresher && fresher < list.length ? [quick('refresh', t('fpNewer'), t('fpNewerSub', { n: localDigits(fresher) }), { newer: true })] : []), quick('arrowRight', t('skip'), t('fpSkipSub'), { all: 'skip' }));
    const items = h('ul', { class: 'fx-clash-list' });
    const byOne = () => {
      for (const c of list) each[c.to.path] = 'keep'; answers.remove(); more.remove(); items.replaceChildren(...list.slice(0, MOST).map((c) => row(c, true))); if (list.length > MOST) items.append(h('li', { class: 'hint' }, `+${localDigits(list.length - MOST)}`));
      sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn primary', onclick: () => give({ each }) }, icon(o.move ? 'scissors' : 'copy'), o.move ? t('filesMove') : t('filesCopy')));
    };
    const more = h('button', { type: 'button', class: 'btn text fx-each', onclick: byOne }, icon('list'), t('fpEach'));
    sh.body.append(h('p', { class: 'fx-line' }, t('fpClashSome', { n: localDigits(list.length), all: localDigits(o.all), name: `⁨${o.name}⁩` })));
    if (one) items.append(row(list[0], false)); sh.body.append(items, answers); if (!one) sh.body.append(more);
  });
}

/** What the clipboard holds, by the folder it was taken from; each can be taken off, and all of it. */
export function clipSheet(clip: () => Clip | null, o: { icon(p: string): HTMLElement; where(dir: string): string; drop(p: string): void; clear(): void }): void {
  pageStyles(); const sh = openSheet(t('fpClipTitle'), t('close')); const list = h('div', { class: 'fx-clip' });
  const draw = () => {
    const c = clip(); if (!c?.paths.length) { sh.close(); return; }
    list.replaceChildren(...clipFolders(c.paths).flatMap((dir) => [h('small', { class: 'src fx-clip-dir' }, icon('folder'), h('bdi', null, o.where(dir))),
      ...c.paths.filter((p) => p.replace(/\/[^/]*$/, '') === dir.replace(/\/+$/, '')).slice(0, MOST).map((p) => h('div', { class: 'fx-row' }, h('div', { class: 'fx-row-main' }, o.icon(p), nameEl(base(p))), iconButton('close', t('fpClipDrop'), () => { o.drop(p); draw(); })))]));
  };
  sh.body.append(list); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { o.clear(); sh.close(); } }, icon('close'), t('filesClipClear'))); draw();
}
