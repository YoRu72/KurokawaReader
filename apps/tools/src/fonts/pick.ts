// The user's word on a name a subtitle asks for, the same on the Fonts page and in the player's sheet, without leaving
// either: a font of the device chosen by eye, one of the look-alikes, the name left as it is, the font drawn now
// refused, and any of it taken back.
import { h, icon, openSheet, toast, debounce } from '../ui/dom';
import { t, localDigits, getLang } from '../i18n';
import { vgrid } from '../ui/vgrid';
import * as Ch from '../player/fontNet/choices';
import * as N from '../player/fontNet';
import type { ShelfFont } from '../player/fontNet/shelf';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import { familiesOf, faceOf, kindOf, narrowed, sorted, type Family } from './families';
import { loadSamples, lineFor, writtenIn, type Samples } from './samples';
import { faceAttrs, watchFaces, type Faces } from './faces';
import { btn, emptyState, ring, searchField } from './bits';
import { kindWord, metaLine } from './words';
import { canCheck, passCheck } from './check';
import * as T from './tries';
import { wearStyles } from './wear';

const pc = (): boolean => document.documentElement.classList.contains('pc');
/** What a choice sheet shows its fonts in: the subtitle's own letters where they are known, else the user's line. */
function lineOf(letters: string | undefined): Samples { const s = loadSamples(localStorage, getLang() === 'ar'); const x = (letters ?? '').replace(/\s+/g, ' ').trim(); if (x.length < 4) return s; const w = writtenIn(x); return { ...s, on: w }; }
const chosen = (asked: string, name: string): void => { toast(t('fpGotFor', { name, asked }), 'info', 5000, { label: t('undoAct'), run: () => void Ch.undoChoice(asked) }); };

/** «Choose myself»: every font of the device drawn, searched by name; one tap chooses. `find`: where to look online instead. */
export async function pickFont(asked: string, o: { letters?: string; find?: () => void; done?: () => void } = {}): Promise<void> {
  wearStyles(); let faces: Faces | null = null; const stop = new AbortController(); const sh = openSheet(t('fpChooseFor', { name: asked }), t('close'), { stack: true, onClose: () => { faces?.dispose(); stop.abort(); } }); sh.el.classList.add('fp-pick'); const line = lineOf(o.letters); let q = ''; let all: Family[] | null = null;
  const field = searchField(t('fontsSearch'), debounce((v: string) => { q = v; draw(); }, 120)); const box = h('div', { class: 'fp-list' }); let grid: ReturnType<typeof vgrid<Family>> | null = null;
  const take = async (f: Family): Promise<void> => { const ok = await Ch.setChoice(asked, { use: 'font', family: f.files[0].families[0] ?? f.name, computer: f.places.every((x) => x === 'computer') }); if (!ok) return; sh.close(); chosen(asked, f.name); o.done?.(); };
  const card = (f: Family): HTMLElement => { const l = lineFor(f.scripts, line); return h('button', { type: 'button', class: 'fp-row', 'data-key': f.key, 'data-family': f.name, onclick: () => void take(f) }, h('span', { class: 'fp-row-top' }, h('b', { dir: 'auto' }, f.name), h('small', { class: 'fp-meta' }, metaLine(f))), h('span', { class: 'fp-sample', dir: l.dir, 'data-why': t('fpNoDraw'), 'data-big': t('fpBigFile'), ...faceAttrs(faceOf(f)) }, l.text)); };
  function draw(): void {
    if (!all) { box.replaceChildren(h('div', { class: 'center small' }, ring())); return; } const l = sorted(narrowed(all, { q }).filter((f) => !f.damaged), q ? 'name' : 'used', getLang());
    if (!l.length) { grid = null; box.replaceChildren(emptyState('type', t(all.length ? 'fontsNoneFound' : 'fpNone'), '')); return; } if (!grid) { grid = vgrid(l, { cls: 'fp-rows', card, estimate: 88 }); box.replaceChildren(grid); } else grid.vg!.set(l, card); faces?.sync();
  }
  sh.body.append(field.el, box); if (o.find) sh.actions.append(btn('globe', t('fpFindOnline'), 'fp-pick-find', () => { sh.close(); o.find!(); })); draw(); faces = watchFaces(sh.el);
  const { readShelf } = await import('../player/fontNet/shelf'); const got = (l: ShelfFont[]): void => { if (!sh.el.isConnected) return; all = familiesOf(l); draw(); }; await readShelf({ computer: pc(), signal: stop.signal, on: (s) => got(s.fonts) }).catch(() => undefined);
}

/** «Use a look-alike»: the nearest fonts, the device's first drawn at once, the open ones tried with a tap. */
export async function likeSheet(asked: string, o: { letters?: string; done?: () => void } = {}): Promise<void> {
  wearStyles(); let faces: Faces | null = null; let off = (): void => undefined; const sh = openSheet(t('fpLikesFor', { name: asked }), t('close'), { stack: true, onClose: () => { faces?.dispose(); off(); } }); sh.el.classList.add('fp-pick', 'fp-likes'); const box = h('div', { class: 'fp-list' }, h('div', { class: 'center small' }, ring())); sh.body.append(h('p', { class: 'hint' }, t('fpLikesHint')), box);
  const line = lineOf(o.letters); const text = (scripts: ScriptName[]): { text: string; dir: 'rtl' | 'ltr' } => lineFor(scripts, line); const offers = await N.likeOffers(asked, { computer: pc(), max: 8 }).catch(() => []); if (!sh.el.isConnected) return; faces = watchFaces(sh.el);
  const draw = (): void => {
    if (!offers.length) { box.replaceChildren(emptyState('type', t('fpLikesNone'), '')); return; }
    box.replaceChildren(h('div', { class: 'fp-rows' }, ...offers.map((x) => {
      const tr = x.here ? undefined : T.tryOf(x.family); const font = tr?.state === 'ready' ? tr.font : null; const l = text((['arabic', 'latin'] as const).filter((y) => x.look[y])); const file: ShelfFont | null = x.here && x.ref ? { ref: x.ref, file: x.family, place: x.computer ? 'computer' : 'added', size: 0, families: [x.family], facts: null } : null; const kind = kindOf({ look: x.look, hands: [] }, line.on);
      const use = async (): Promise<void> => { if (x.here) { if (!(await Ch.setChoice(asked, { use: 'font', family: x.family, computer: x.computer }))) return; chosen(asked, x.family); } else if (font) { if (!(await T.get(font, asked))) return; } sh.close(); o.done?.(); };
      const act: HTMLElement[] = x.here || font ? [btn('check', t('fpUseThis'), 'fp-like-use', () => void use(), 'primary')] : tr?.state === 'coming' ? [h('span', { class: 'fp-coming', role: 'status' }, ring(), T.comingWord(tr))] : tr?.state === 'no' ? [h('small', { class: 'fp-why' }, T.whyNot(tr.why)), btn('refresh', t('tryAgain'), 'fp-like-try', () => { T.forget(x.family); void T.start({ family: x.ask }, o.letters); })]
        : tr?.state === 'check' ? [canCheck() ? btn('external', t('fnOpenCheck'), 'fn-check', async () => { const r = await passCheck(tr.host, x.family); T.forget(x.family); if (r === 'passed') void T.start({ family: x.ask }, o.letters); else if (r) { await Ch.setChoice(asked, { use: 'font', family: r[0] }); sh.close(); o.done?.(); } }) : h('small', { class: 'fp-why' }, t('fnNeedsUser'))] : [btn('eye', t('fpTry'), 'fp-like-try', () => void T.start({ family: x.family }, o.letters))];
      return h('div', { class: 'fp-row fp-found' + (file || font ? ' drawn' : ''), 'data-family': x.family }, h('span', { class: 'fp-row-top' }, h('b', { dir: 'auto' }, x.family), h('small', { class: 'fp-meta' }, [kind ? kindWord(kind.kind) : '', x.same ? t('fpSameWidth') : ''].filter(Boolean).join(' · '))),
        file ? h('span', { class: 'fp-sample', dir: l.dir, 'data-why': t('fpNoDraw'), ...faceAttrs(file) }, l.text) : font ? h('span', { class: 'fp-sample', dir: l.dir, 'data-st': 'on', style: { fontFamily: `"kt-${font.id}", var(--fp-blank)` } }, l.text) : null, h('span', { class: 'fp-row-foot' }, h('small', { class: 'fp-from' }, x.here ? t('fpHere') : t('fpOpenFont')), h('span', { class: 'fp-row-acts' }, ...act)));
    }))); faces?.sync();
  };
  off = T.onTries(draw); draw();
}
/** «Leave it»: not looked for any more, its lines in the usual font; said, with Undo. */
export async function leaveIt(asked: string, done?: () => void): Promise<void> { if (!(await Ch.setChoice(asked, { use: 'leave' }))) return; done?.(); toast(t('fpLeft', { name: asked }), 'info', 5000, { label: t('undoAct'), run: () => void Ch.undoChoice(asked).then(done) }); }
/** A choice taken back (said, with Undo). */
export async function takeBack(asked: string, done?: () => void): Promise<void> { const l = await Ch.undoChoice(asked); done?.(); if (l.length) toast(t('fpTakenBack', { name: asked }), 'info', 5000, { label: t('undoAct'), run: () => void Ch.putBack(l).then(done) }); }

export interface ChoiceOpts { letters?: string; /** The search by hand, where there is one to go to. */ find?: () => void; done?: () => void; /** Left out where the caller has it already. */ search?: boolean }
/** The four ways out for a name not found, as equal buttons. */
export function choiceButtons(asked: string, o: ChoiceOpts = {}): HTMLElement {
  const st = N.stateOf(asked); const by = (st?.state === 'notFound' || (st?.state === 'replaced' && !st.by)) && o.find; const again = (): void => { if (by) o.find!(); else { if (st?.state === 'needsUser' && st.host) N.resumeHost(st.host); void N.ensureFonts([asked], { force: true, ...(o.letters ? { text: o.letters } : {}) }); } };
  return h('div', { class: 'fp-choices' }, o.search === false ? null : btn('search', t(by ? 'fpFindByName' : 'search'), 'fp-c-search', again), btn('type', t('fpChooseMyself'), 'fp-c-pick', () => void pickFont(asked, o)), btn('copy', t('fpUseLike'), 'fp-c-like', () => void likeSheet(asked, o)), btn('minus', t('fpLeaveIt'), 'fp-c-leave', () => void leaveIt(asked, o.done)));
}
export const nameList = (l: string[], max = 3): string => { const and = getLang() === 'ar' || getLang() === 'ja' ? '، ' : ', '; const sep = getLang() === 'ja' || getLang() === 'zh' ? '、' : and; return l.slice(0, max).join(sep) + (l.length > max ? ` +${localDigits(l.length - max)}` : ''); };
export const chev = (open: boolean): SVGElement => icon(open ? 'chevronUp' : 'chevronDown');
