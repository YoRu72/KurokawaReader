// This book: the fonts it asks for and does not bring, each with the words it draws, how it stands, and what can be
// done — looked for together by one button, seen on the page at once, kept when the reader says so.
import { h, pickSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { fontsSync, type CustomFont } from '../fonts';
import { getSettings, updateForBook, updateSettings, bookScoped } from '../settings';
import { findPrefs, setFindPrefs } from './engine';
import { openBook } from './open';
import * as M from './missing';
import { btn, coming, empty, place, ring, rowOf, sample, site, tellComing, type Ctx, type Part, type Rows } from './bits';
import { handsOf, wholeScripts } from './keep';
import { comingWord, whyNot } from './tries';

export function bookPart(c: Ctx): Part {
  const el = h('div', { class: 'ff-part' }); let looked = false; let lastDraw = ''; const rows: Rows = new Map(); let mineN = 0;
  const sw = (label: string, hint: string, on: boolean, act: string, run: (v: boolean) => void): HTMLElement => { const i = h('input', { type: 'checkbox', role: 'switch', 'data-act': act, onchange: () => run(i.checked) }) as HTMLInputElement; i.checked = on; return h('label', { class: 'ff-switch' }, h('span', null, h('b', null, label), hint ? h('small', null, hint) : null), h('span', { class: 'switch' }, i, h('i'))); };
  const ownLook = (): HTMLElement => sw(t('publisherStyles'), t('ffOwnLookLine'), getSettings().publisherStyles, 'ff-look', (v) => { if (bookScoped()) updateForBook({ publisherStyles: v }); else updateSettings({ publisherStyles: v }); openBook()?.root.dispatchEvent(new CustomEvent('kr-rerender', { bubbles: true })); window.setTimeout(() => void M.pageChanged().then(() => draw()), 600); });
  const row = (l: M.Lack): HTMLElement => {
    const st = M.stateOf(l); const css = st.s === 'here' ? st.font.family : st.s === 'found' ? M.foundCss(l) : ''; const hands = st.s === 'here' ? handsOf(st.font.scripts ?? []) : st.s === 'found' ? handsOf(st.font.files.flatMap((f) => wholeScripts(f.facts))) : [];
    const word = l.asIs ? t('ffPdfArabic') : st.s === 'here' ? t(st.byName ? 'ffDrawnMine' : 'ffDrawnBy', { name: st.font.name }) : st.s === 'found' ? t('ffFoundAt', { name: st.font.label ?? st.font.family }) : st.s === 'left' ? t('ffLeft') : st.s === 'check' ? t('ffCheckLine', { name: st.label }) : st.s === 'no' ? whyNot(st.why === 'notFound' ? 'notFoundAny' : st.why) : st.s === 'looking' ? '' : t(l.locked ? 'ffLocked' : 'ffNotInBook');
    const mine = (): HTMLElement | null => (fontsSync().some((f) => !f.damaged) ? btn('type', t('ffUseMine'), 'ff-mine', () => pick(l), 'outlined') : null); const leave = (): HTMLElement => btn(null, t('ffLeave'), 'ff-leave', () => void M.leaveIt(l), 'outlined');
    const acts: (HTMLElement | null)[] = l.asIs ? [] : st.s === 'looking' ? [coming(st.percent !== undefined ? comingWord(st.percent) : t('ffSearching')), btn(null, t('cancel'), 'ff-stop', () => st.stop.abort(), 'outlined')]
      : st.s === 'found' ? [btn('check', t('ffKeep'), 'ff-keep', async () => { if (await M.keepOne(l)) toast(t('ffKept', { name: l.name })); else toast(t('ffKeepFailed', { name: l.name }), 'error', 5000); }, 'primary'), leave()]
      : st.s === 'here' ? [mine(), leave()] : st.s === 'left' ? [btn('undo', t('ffLookAgain'), 'ff-back', () => void M.useFor(l, null), 'outlined')]
      : st.s === 'check' ? [site(st.host), btn('refresh', t('tryAgain'), 'ff-one', () => void M.findOne(l)), mine()] : [btn(st.s === 'no' ? 'refresh' : 'search', t(st.s === 'no' ? 'tryAgain' : 'ffFind'), 'ff-one', () => void M.findOne(l)), st.s === 'no' ? btn('search', t('ffLike'), 'ff-like', () => c.go('find', { q: l.name }), 'outlined') : null, mine()];
    return h('div', { class: 'ff-row', 'data-lack': l.key, 'data-state': l.asIs ? 'asis' : st.s }, h('div', { class: 'ff-row-text' }, h('b', { dir: 'auto' }, l.name), word ? h('small', null, word) : null), css && l.sample ? sample(css, hands, l.sample) : l.sample ? h('p', { class: 'ff-words', dir: 'auto' }, l.sample) : null, acts.some(Boolean) ? h('div', { class: 'ff-acts' }, ...acts) : null);
  };
  function pick(l: M.Lack): void { const list: [string, string][] = fontsSync().filter((f) => !f.damaged).map((f) => [f.id, f.name]); const st = M.stateOf(l); void Promise.resolve(pickSheet(l.name, list, st.s === 'here' ? st.font.id : '', (id: string) => { const f = fontsSync().find((x: CustomFont) => x.id === id); if (f) void M.useFor(l, f); }, t('close'))); }
  function options(): HTMLElement {
    const p = findPrefs(); return h('div', { class: 'ff-switches' }, sw(t('ffOnline'), t('ffOnlineLine'), p.enabled, 'ff-online', (v) => { setFindPrefs({ enabled: v }); draw(true); }),
      ...(p.enabled ? [sw(t('ffWifi'), '', p.wifiOnly, 'ff-wifi', (v) => { setFindPrefs({ wifiOnly: v }); }), sw(t('ffAuto'), t('ffAutoLine'), p.auto, 'ff-auto', (v) => { setFindPrefs({ auto: v }); if (v) void M.findAll(true); })] : []));
  }
  function draw(force = false): void {
    const b = openBook(); if (!b) return; const l = M.lacks(); const own = M.ownLook(); const online = findPrefs().enabled;
    mineN = fontsSync().filter((f) => !f.damaged).length; const now = JSON.stringify([looked, own, online, mineN > 0, l.map((x) => { const s = M.stateOf(x); return [x.key, s.s, s.s === 'here' ? s.font.id : s.s === 'no' ? s.why : '']; })]); for (const x of l) { const s = M.stateOf(x); const r = rows.get(x.key); if (r && s.s === 'looking' && s.percent !== undefined) tellComing(r.el, comingWord(s.percent)); }
    if (!force && now === lastDraw && el.childElementCount) return; lastDraw = now;
    if (!looked) { el.replaceChildren(h('div', { class: 'ff-status', role: 'status' }, ring(), h('span', null, t('ffLooking'))), ...Array.from({ length: 3 }, () => h('div', { class: 'ff-row ff-wait', 'aria-hidden': 'true' }, h('span', { class: 'ff-bone' }), h('span', { class: 'ff-bone big' })))); return; }
    const look = b.kind === 'text' && !own ? ownLook() : null; const want = M.wanted(); const at = (document.activeElement as HTMLElement | null)?.dataset.act; const lack = document.activeElement?.closest<HTMLElement>('.ff-row')?.dataset.lack;
    if (!l.length) { el.replaceChildren(...[look, empty('check', t(b.kind === 'pdf' ? 'ffAllHerePdf' : b.books.some((x) => x.format === 'epub') ? 'ffAllHere' : 'ffNoStyles'), '', btn('search', t('ffFindAny'), 'ff-go-find', () => c.go('find')))].filter((x): x is HTMLElement => !!x)); return; }
    place(el, [h('p', { class: 'ff-lead' }, t('ffLackN', { n: localDigits(l.length) })), look, !look && want.length && online ? h('div', { class: 'ff-acts ff-top' }, btn('search', t('ffFindMissing'), 'ff-all', () => void M.findAll(), 'primary')) : null, ...l.map((x) => { const s = M.stateOf(x); return rowOf(rows, x.key, JSON.stringify([s.s, s.s === 'here' ? [s.font.id, s.byName] : s.s === 'found' ? s.font.id : s.s === 'no' ? s.why : s.s === 'check' ? s.host : '', mineN > 0]), () => row(x)); }), options()]);
    if (at && !el.contains(document.activeElement)) el.querySelector<HTMLElement>(`${lack ? `[data-lack="${CSS.escape(lack)}"] ` : ''}[data-act="${at}"]`)?.focus({ preventScroll: true });
  }
  const off = M.onLacks(() => draw());
  return { el, draw: () => { draw(); if (!looked) void M.lookAtBook().catch(() => null).then(() => { looked = true; draw(); }); }, dispose: off };
}
