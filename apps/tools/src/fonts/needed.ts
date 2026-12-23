// Needed: the names subtitles asked for and did not get, each with the show that asked and the four ways out; a whole
// season looked through at once, with how far it is; and every choice made so far, each of which can be taken back.
import { h, icon, iconButton, pickSheet, toast } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { getSettings } from '../settings';
import { normName } from '../player/fontResolve';
import * as Ch from '../player/fontNet/choices';
import * as N from '../player/fontNet';
import { isReady, seasonFonts, type Season, type SeasonFont, type SeasonFrom } from '../player/fontNet/season';
import { forgetAsked, putAskedBack, readAsked, stillAsked, type Asked } from './asked';
import { btn, emptyState, ring } from './bits';
import { choiceButtons, chev, nameList, takeBack } from './pick';
import { canCheck, passCheck } from './check';
import { nameKey, type Family } from './families';
import type { Ctx, Part } from './ctx';

const baseName = (p: string): string => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
type Show = { title: string; from: SeasonFrom; id: string };

export function neededPart(c: Ctx): Part {
  const open = new Set<string>(); let show: Show | null = null; let season: Season | null = null; let stop: AbortController | null = null; let broken = false; let frame = 0; let gone = false; let looked = false;
  const seasonBox = h('section', { class: 'fp-card fp-season', hidden: true }); const names = h('section', { class: 'fp-names' }); const choices = h('section', { class: 'fp-choices-made' }); const status = h('div', { class: 'fp-none-box' });
  const el = h('div', { class: 'fp-part fp-needed' }, status, h('div', { class: 'fp-needed-cols' }, h('div', { class: 'fp-needed-main' }, seasonBox, names), choices));
  const soon = (): void => { if (!frame && !gone) frame = requestAnimationFrame(() => { frame = 0; if (!gone) draw(); }); };
  const online = (): boolean => getSettings().onlineFonts?.enabled !== false;

  /* ---------- the names ---------- */
  const wanted = (): Asked[] => { if (!c.shelf()) return []; const here = namesHere(c.families()); return stillAsked((n) => here.has(nameKey(n))).filter((a) => !Ch.choiceFor(a.name)); };
  const stateLine = (name: string): { text: string; busy?: boolean; bad?: boolean; host?: string } => {
    const st = N.stateOf(name); const like = Ch.likeFor(name); if (st?.state === 'searching') { const p = st.loading?.percent; return { text: p !== undefined ? `${t('fnLoading')} · ${localDigits(p)}%` : st.loading ? t('fnLoading') : t('fnSearching'), busy: true }; }
    if (st?.state === 'needsUser') return { text: t('fnNeedsUser'), host: st.host }; if (like) return { text: t('fpDrawnLike', { name: like.family }) }; if (!st) return { text: t(online() ? 'fpNotYet' : 'fpOnlineOff') };
    if (st.state === 'replaced' && !st.by) return { text: `${t('fnNotFound')} · ${t('fnReplaced', { x: st.twin ?? '' })}`, bad: true };
    return { text: t(st.state === 'offline' ? 'fnOffline' : st.state === 'tooBig' ? 'fnTooBig' : st.state === 'wrongFont' ? 'fnWrongFont' : st.state === 'unsupported' ? 'fnUnsupported' : st.state === 'failed' ? 'fnFailed' : st.state === 'notFound' ? 'fnNotFound' : 'fpHere'), bad: ['notFound', 'failed', 'wrongFont', 'unsupported', 'tooBig'].includes(st.state) };
  };
  function row(name: string, o: { from: string; letters?: string; line?: ReturnType<typeof stateLine>; forget?: () => void }): HTMLElement {
    const l = o.line ?? stateLine(name); const key = normName(name); const on = open.has(key); const again = (): void => { if (l.host) N.resumeHost(l.host); void N.ensureFonts([name], { force: true }); soon(); };
    return h('div', { class: 'fp-need' + (on ? ' on' : ''), 'data-family': name, 'data-state': l.busy ? 'searching' : l.host ? 'needsUser' : l.bad ? 'bad' : '' }, h('div', { class: 'fp-need-top' }, h('button', { type: 'button', class: 'fp-need-head', 'aria-expanded': String(on), onclick: () => { if (on) open.delete(key); else open.add(key); draw(); } }, h('span', { class: 'fp-need-icon' }, l.busy ? ring() : icon(l.bad ? 'alert' : 'type')), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, name), o.from ? h('small', { dir: 'auto' }, o.from) : null, h('small', { class: 'fp-need-state' }, l.text)), chev(on)),
      l.host && canCheck() ? btn('external', t('fnOpenCheck'), 'fn-check', async () => { const r = await passCheck(l.host!, name, () => wanted().map((a) => a.name)); if (r === 'passed') again(); else if (r) await c.reload(); }) : null),
      on ? h('div', { class: 'fp-need-body' }, choiceButtons(name, { letters: o.letters, find: () => c.go('find', { q: name, asked: name }), done: () => { open.delete(key); void c.reload(); } }), o.forget ? btn('trash', t('fpForget'), 'fp-forget', o.forget, 'text small') : null) : null);
  }
  function drawNames(l: Asked[]): void {
    names.hidden = !l.length; if (!l.length) { names.replaceChildren(); return; } const idle = l.filter((a) => N.stateOf(a.name)?.state !== 'searching'); const kids = h('div', { class: 'fp-needs' }, ...l.map((a) => row(a.name, { from: nameList(a.by.map((b) => (b.episode ? `${b.title} · ${localDigits(b.episode)}` : b.title)), 2), forget: () => { const was = forgetAsked([a.name]); c.redraw(); toast(t('fpForgotten', { name: a.name }), 'info', 5000, { label: t('undoAct'), run: () => { putAskedBack(was); c.redraw(); } }); } })));
    names.replaceChildren(h('header', { class: 'fp-sec-head' }, h('h3', null, t('fpNeededNames', { n: localDigits(l.length) })), l.length > 1 && idle.length && online() ? btn('search', t('fpSearchAll'), 'fp-search-all', () => { void N.ensureFonts(idle.map((a) => a.name), { force: true }); soon(); }) : null), kids);
  }
  /* ---------- a season ---------- */
  const shows = (): Show[] => { const m = new Map<string, Show>(); for (const a of Object.values(readAsked()).sort((x, y) => y.at - x.at)) for (const b of a.by) if (b.path && !m.has(b.title)) m.set(b.title, { title: b.title, id: b.path, from: { beside: b.path } }); return [...m.values()]; };
  const canDir = !!window.kurokawaTools?.pickDir || c.mode === 'phone';
  const pickFolder = async (): Promise<void> => { const { pickDir } = await import('../views/videosLocal'); const d = await pickDir(); if (d) look({ title: baseName(d), id: d, from: { dir: d } }, false); };
  function look(s: Show, ask: boolean, force = false): void {
    stop?.abort(); const mine = (stop = new AbortController()); if (show?.id !== s.id) season = null; show = s; broken = false; looked = true; draw();
    void seasonFonts(s.from, { signal: mine.signal, ask, force, on: (x) => { if (stop === mine) { season = x; soon(); } } }).then((x) => { if (stop !== mine) return; season = x; stop = null; if (ask) void c.reload(); else draw(); }).catch(() => { if (stop === mine) { stop = null; broken = true; draw(); } });
  }
  const seasonLine = (x: SeasonFont): ReturnType<typeof stateLine> => { const st = x.state; return st === 'searching' ? stateLine(x.family).busy ? stateLine(x.family) : { text: t('fnSearching'), busy: true } : { text: st === 'like' ? t('fpDrawnLike', { name: x.like ?? '' }) : st === 'needsUser' ? t('fnNeedsUser') : t(st === 'offline' ? 'fnOffline' : st === 'failed' ? 'fnFailed' : st === 'notFound' ? 'fnNotFound' : 'fpNotYet'), bad: st === 'failed' || st === 'notFound', ...(x.host ? { host: x.host } : {}) }; };
  function drawSeason(): void {
    const l = shows(); seasonBox.hidden = !l.length && !canDir && !show; if (seasonBox.hidden) return; const s = season; const busy = !!stop; const lost = s?.fonts.filter((x) => !isReady(x.state)) ?? []; const ready = s?.fonts.filter((x) => isReady(x.state)) ?? [];
    const other = canDir || l.length > 1 ? iconButton('folder', t('fpOtherSeason'), (e) => { if (!l.length) { void pickFolder(); return; } pickSheet(t('fpOtherSeason'), [...l.map((x) => [x.id, x.title, 'film'] as [string, string, string]), ...(canDir ? [['', t('fpPickFolder'), 'folder'] as [string, string, string]] : [])], show?.id ?? '-', (v) => { if (!v) void pickFolder(); else { const x = l.find((y) => y.id === v); if (x) look(x, false); } }, t('close'), e); }) : null; if (other) other.dataset.act = 'fp-other';
    const head = h('header', { class: 'fp-sec-head' }, h('div', { class: 'grow' }, h('h3', null, t('fpSeason')), h('small', { dir: 'auto' }, show ? show.title : t('fpSeasonHint'))), show ? other : null);
    if (!show) { seasonBox.replaceChildren(head, h('div', { class: 'fp-shows' }, ...l.slice(0, 4).map((x) => h('button', { type: 'button', class: 'chip', dir: 'auto', 'data-show': x.title, onclick: () => look(x, false) }, icon('film'), x.title)), canDir ? h('button', { type: 'button', class: 'chip', 'data-act': 'fp-folder', onclick: () => void pickFolder() }, icon('folder'), t('fpPickFolder')) : null)); return; }
    if (broken) { seasonBox.replaceChildren(head, h('p', { class: 'hint', role: 'alert' }, t('fpSeasonBroken')), btn('refresh', t('tryAgain'), 'fp-season-again', () => look(show!, false))); return; }
    const reading = !s || s.stage === 'reading'; const share = !s ? 0 : reading ? (s.files ? s.read / s.files : 0) : s.total ? s.ready / s.total : 1;
    const word = !s ? t('checking') : reading ? t('fpReading', { n: localDigits(s.read), m: localDigits(s.files) }) : !s.files ? t('fpSeasonNoFiles') : !s.total ? t('fpSeasonNoFonts') : lost.length ? t('fpReadyN', { n: localDigits(s.ready), m: localDigits(s.total) }) : t('fpAllReady', { n: localDigits(s.total) });
    const notes = s && !reading ? [s.closed ? t('fpClosedN', { n: localDigits(s.closed) }) : '', s.unread.length ? t('fpUnreadN', { n: localDigits(s.unread.length) }) : ''].filter(Boolean) : [];
    const have = ready.length ? h('details', { class: 'fp-ready', open: open.has('#ready'), ontoggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open) open.add('#ready'); else open.delete('#ready'); } }, h('summary', null, icon('check'), t('fpReadyList', { n: localDigits(ready.length) })), h('ul', null, ...ready.map((x) => h('li', null, h('bdi', null, x.family), h('small', null, x.state === 'chosen' ? t('fpDrawnIn', { name: x.chosen ?? '' }) : x.state === 'left' ? t('fpLeftAlone') : t('fpHere')))))) : null;
    seasonBox.replaceChildren(head, h('div', { class: 'fp-season-now', role: 'status' }, busy ? ring() : icon(lost.length ? 'info' : 'check'), h('span', { class: 'grow' }, word), busy ? btn(null, t('cancel'), 'fp-season-stop', () => { stop?.abort(); stop = null; if (!season || season.stage === 'reading') { show = null; season = null; } draw(); }, 'text small') : null), h('div', { class: 'fp-bar', 'aria-hidden': 'true' }, h('i', { style: { width: `${Math.round(share * 100)}%` } })), ...notes.map((n) => h('p', { class: 'hint' }, n)),
      lost.length && !busy ? online() ? btn('download', t('fpSeasonGet', { n: localDigits(lost.length) }), 'fp-season-get', () => look(show!, true, true), 'primary') : h('p', { class: 'hint' }, t('fpOnlineOff')) : '', h('div', { class: 'fp-needs' }, ...lost.map((x) => row(x.family, { from: t('fpInFiles', { n: localDigits(x.files.length) }), letters: x.letters, line: seasonLine(x) }))), have ?? '');
  }
  /* ---------- the choices made ---------- */
  function drawChoices(): number {
    const made = Ch.listChoices(); const not = Ch.listRefusals(); const likes = Object.values(readLikes()); const li = (ic: string, name: string, line: string, act: string, run: () => void, label = t('fpTakeBack')): HTMLElement => h('li', { 'data-family': name }, icon(ic), h('span', { class: 'grow' }, h('b', { dir: 'auto' }, name), h('small', { dir: 'auto' }, line)), btn('undo', label, act, run, 'text small'));
    const done = (): void => { void c.reload(); }; const rows = [...made.map((x) => li(x.use === 'leave' ? 'minus' : 'type', x.asked, x.use === 'leave' ? t('fpLeftAlone') : t('fpDrawnIn', { name: x.family ?? '' }), 'fp-unchoose', () => void takeBack(x.asked, done))), ...likes.filter((x) => !made.some((y) => normName(y.asked) === normName(x.asked))).map((x) => li('copy', x.asked, t('fpDrawnLike', { name: x.family }), 'fp-unlike', () => void Ch.dropLike(x.asked).then(done))),
      ...not.map((x) => li('eyeOff', x.asked, t('fpRefusedN', { names: nameList(x.not.map((y) => y.name ?? '').filter(Boolean), 2) || localDigits(x.not.length) }), 'fp-unrefuse', () => void Ch.unrefuse(x.asked).then(done), t('fpAllowAgain')))];
    choices.hidden = !rows.length; if (!rows.length) choices.replaceChildren(); else choices.replaceChildren(h('header', { class: 'fp-sec-head' }, h('h3', null, t('fpChoicesMade')), made.length > 1 ? btn(null, t('fpTakeAll'), 'fp-unchoose-all', async () => { const l = await Ch.undoChoice(); done(); toast(t('fpTakenAll', { n: localDigits(l.length) }), 'info', 5000, { label: t('undoAct'), run: () => void Ch.putBack(l).then(done) }); }, 'text small') : null), h('ul', { class: 'fp-made' }, ...rows)); return rows.length;
  }
  const readLikes = (): Record<string, Ch.Like> => Object.fromEntries(Object.values(readAsked()).map((a) => Ch.likeFor(a.name)).filter((x): x is Ch.Like => !!x).map((x) => [normName(x.asked), x]));

  function draw(): void {
    if (gone) return; if (!c.shelf()) { status.replaceChildren(h('div', { class: 'center small' }, ring())); return; }
    const l = wanted(); const inSeason = new Set((season?.fonts ?? []).map((x) => normName(x.family))); drawNames(l.filter((a) => !inSeason.has(normName(a.name)))); drawSeason(); const n = drawChoices(); el.classList.toggle('one', !n);
    status.replaceChildren(...(l.length || looked ? [] : [emptyState('check', t('fpNeededNone'), t('fpNeededNoneLine'))]));
  }
  const off = N.subscribe((s) => { if (s.state === 'saved') void c.reload(); soon(); }); const on = (): void => soon(); window.addEventListener('kt-fontchoice', on);
  return { el, draw, dispose: () => { gone = true; stop?.abort(); off(); window.removeEventListener('kt-fontchoice', on); if (frame) cancelAnimationFrame(frame); } };
}
/** Every name of the fonts here, read once for a list of them. */
const read = new WeakMap<Family[], Set<string>>();
function namesHere(l: Family[]): Set<string> { let s = read.get(l); if (!s) read.set(l, (s = new Set(l.filter((f) => !f.damaged).flatMap((f) => f.names.map(nameKey))))); return s; }
/** How many names wait (the tab's badge). */
export function neededCount(c: Ctx): number { if (!c.shelf()) return 0; const l = Object.values(readAsked()); if (!l.length) return 0; const here = namesHere(c.families()); return l.filter((a) => a?.name && !here.has(nameKey(a.name)) && !Ch.choiceFor(a.name)).length; }
