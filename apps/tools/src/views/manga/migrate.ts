// Works moved to other extensions, step by step: which works (the extensions they are read from, those that are gone
// first), where to look, what was found beside what one has, and then all at once — with a way back. Only one such move
// is under way at a time; the page can be left and come back to while it looks.
import { getLang, t } from '../../i18n';
import type { Strings } from '../../i18n/en';
import { back, navigate } from '../../router';
import { onBack } from '../../ui/backstack';
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { reorderList } from '../../ui/reorder';
import { offerUndo } from '../../ui/undo';
import { vgrid, type VGridEl } from '../../ui/vgrid';
import { infosFor } from '../../manga/adopt';
import { buildChapters } from '../../manga/chapters';
import type { EngineManga, EngineSource } from '../../manga/engine';
import { jobsOf, takeOut } from '../../manga/jobs';
import { readsIn } from '../../manga/known';
import { libraryPort } from '../../manga/library';
import { byHand, mayJoin, MoveList, movePrefs, takeOver, type Match, type MoveItem, type MoveParts } from '../../manga/migrate';
import { asAsked, coverOf, itemsShown, onPolicyChange, wouldGo } from '../../manga/policy';
import { mangaPrefs, readingLangs } from '../../manga/prefs';
import { shownTitle } from '../../manga/titles';
import type { LibraryEntry, Work } from '../../manga/types';
import { engineReady } from '../../manga/updateRun';
import { readSources } from './library';
import { reasonOf } from './librarySheets';
import { button, counted, cover, face, foundCover, langName, nChapters, num, nWorks, onOff, stateBlock, subPage, switchRow, titleOf } from './libraryUi';
import { partNth } from './partUi';
import { veil } from './veil';

type Key = keyof Strings; type Step = 'from' | 'works' | 'where' | 'match' | 'done';
interface Run { step: Step; /** The source whose works are chosen from ('' : those no longer here). */ from: string | null; picked: Set<string>; /** Opened for these works: the first two steps are left out. */ given: boolean; list: MoveList | null; extra: string; result: { n: number; how: 'move' | 'copy'; undo: () => Promise<void>; left: LibraryEntry[] } | null }
const fresh = (): Run => ({ step: 'from', from: null, picked: new Set(), given: false, list: null, extra: '', result: null }); let run = fresh();
/** The page, for these works; without any, the reader says which. */
export function openMove(keys?: readonly string[]): void { if (keys?.length) { run.list?.stop(); run = { ...fresh(), step: 'where', picked: new Set(keys), given: true }; } else if (run.given || run.step === 'done') { run.list?.stop(); run = fresh(); } navigate('/manga/migrate'); }

export function render(host: HTMLElement): () => void {
  const page = subPage(host, t('mlMoveTitle'), 'ml-move', '/manga/library'), step = h('div', { class: 'ml-step1' }), foot = h('div', { class: 'ml-foot' }); page.body.append(step); host.append(foot); let gone = false, sources: ReadonlyMap<string, EngineSource> | null = null, installed: ReadonlySet<string> = new Set(), taking = false, hurry = (): void => undefined, grid: VGridEl<MoveItem> | null = null, offList: (() => void) | null = null, raf = 0;
  /** Installed, but not to be shown while works for adults are off: neither named, nor counted, nor taken away. */
  const held = (id: string): boolean => installed.has(id) && !sources!.has(id);
  /** The places of a work that a move would replace. */
  const leaves = (e: LibraryEntry): string[] => [...new Set(e.work.sourceRefs.map((r) => r.sourceId))].filter((id) => !held(id) && (run.from === null || (run.from ? id === run.from : !sources!.has(id))));
  const name = (id: string): string => sources?.get(id)?.name ?? t('mlSrcGone'), chosen = (): LibraryEntry[] => libraryPort.all().filter((e) => run.picked.has(e.workKey)), to = (s: Step): void => { run.step = s; page.body.scrollTop = 0; draw(); };
  const heading = (n: number, title: string, note?: string): HTMLElement => h('div', { class: 'ml-h' }, h('span', { class: 'ml-n' }, t('mlStep', { a: num(run.given ? n - 1 : n), b: num(run.given ? 2 : 3) })), h('h2', null, title), note ? h('p', null, note) : null);

  /* ---------- which works ---------- */
  function from(): void {
    const by = new Map<string, LibraryEntry[]>(); for (const e of libraryPort.all()) for (const id of new Set(e.work.sourceRefs.filter((r) => !held(r.sourceId)).map((r) => (sources!.has(r.sourceId) ? r.sourceId : '')))) { const l = by.get(id); if (l) l.push(e); else by.set(id, [e]); } const all = [...by].sort((a, b) => Number(!!a[0]) - Number(!!b[0]) || b[1].length - a[1].length);
    foot.replaceChildren(); foot.hidden = true; if (!all.length) { step.replaceChildren(stateBlock('books', t('mlEmpty'), null, button(t('back'), () => back('/manga/library')))); return; }
    step.replaceChildren(heading(1, t('mlFrom')), h('div', { class: 'ml-rows ml-srcs' }, ...all.map(([id, l]) => { const s = sources!.get(id); return h('button', { type: 'button', class: 'ml-mi', 'data-id': id || 'gone', onclick: () => { run.from = id; run.picked = new Set(l.map((e) => e.workKey)); to('works'); } }, id ? face(s!.name, s!.icon) : h('span', { class: 'ml-face none', 'aria-hidden': 'true' }, icon('puzzle')), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, id ? s!.name : t('mlSrcGone')), h('small', null, id ? langName(s!.lang) : t('mlSrcGoneNote'))), h('b', null, num(l.length)), icon('arrowRight')); })));
  }
  function works(): void {
    const l = libraryPort.all().filter((e) => e.work.sourceRefs.some((r) => (run.from ? r.sourceId === run.from : !installed.has(r.sourceId)))); const all = l.map((e) => ({ e, title: titleOf(e.work) })).sort((a, b) => a.title.localeCompare(b.title, getLang(), { numeric: true })); const count = h('span', { class: 'grow' }), next = button(t('mlNext'), () => to('where'), { kind: 'primary', id: 'next' });
    const card = (x: { e: LibraryEntry; title: string }): HTMLElement => { const on = run.picked.has(x.e.workKey); return h('button', { type: 'button', class: `ml-mi ml-pickcat${on ? ' on' : ''}`, role: 'checkbox', 'aria-checked': String(on), 'data-key': x.e.workKey, onclick: () => { if (on) run.picked.delete(x.e.workKey); else run.picked.add(x.e.workKey); say(); } }, cover({ key: x.e.workKey, work: x.e.work, title: x.title }), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, x.title), h('small', { dir: 'auto' }, x.e.work.authors[0] ?? '')), h('i', { class: 'ml-mark', 'aria-hidden': 'true' }, on ? icon('check') : null)); };
    const g = vgrid(all, { cls: 'ml-two-col', card, estimate: 68 }), every = button('', () => { if (run.picked.size === all.length) run.picked.clear(); else run.picked = new Set(l.map((e) => e.workKey)); say(); }, { kind: 'text', small: true, id: 'all' }); const say = (): void => { count.textContent = t('mlPicked', { n: num(run.picked.size) }); every.lastElementChild!.textContent = t(run.picked.size === all.length ? 'mlPickNone' : 'mlPickAll'); next.disabled = !run.picked.size; g.vg!.set(all); };
    step.replaceChildren(heading(1, run.from ? name(run.from) : t('mlSrcGone')), g); foot.hidden = false; foot.replaceChildren(count, every, next); say();
  }

  /* ---------- where to look ---------- */
  /** The reader's own order, else his languages first. */
  function order(): EngineSource[] { const p = movePrefs.get(), langs = readingLangs(), mine = mangaPrefs(), speaks = (s: EngineSource): number => (s.lang === 'all' || s.lang === 'multi' ? langs.length : (langs.findIndex((l) => readsIn([s.lang], l)) + 1 || 99) - 1); const at = (id: string): number => { const i = p.sources.indexOf(id), j = mine.sources.indexOf(id); return i >= 0 ? i : j >= 0 ? 1000 + j : 1e6; }; return [...sources!.values()].filter((s) => s.supported && !mine.off.includes(s.id)).sort((a, b) => at(a.id) - at(b.id) || speaks(a) - speaks(b) || a.name.localeCompare(b.name)); }
  let use: Set<string> | null = null;
  function where(): void {
    const p = movePrefs.get(), all = order(), langs = readingLangs(); use ??= new Set((p.sources.length ? all.filter((s) => p.sources.includes(s.id)) : all.filter((s) => s.id !== run.from && (s.lang === 'all' || s.lang === 'multi' || langs.some((l) => readsIn([s.lang], l))))).slice(0, p.sources.length ? 99 : 8).map((s) => s.id)); const go = button(t('mlLook'), () => look(), { kind: 'primary', icon: 'search', id: 'look' }); const count = h('span', { class: 'grow' });
    if (!all.length) { foot.hidden = true; step.replaceChildren(heading(2, t('mlWhere')), stateBlock('puzzle', t('mlNoExt'), null, button(t('mlToExt'), () => navigate('/manga/extensions'), { kind: 'primary' }))); return; }
    const keep = (ids: string[]): void => { movePrefs.edit((q) => ({ ...q, sources: ids.filter((id) => use!.has(id)) })); }; let ids = all.map((s) => s.id).sort((a, b) => Number(use!.has(b)) - Number(use!.has(a))); const by = new Map(all.map((s) => [s.id, s]));
    const list = reorderList({ listClass: 'ml-cats', rowClass: 'ml-cat', moveLabel: (l) => t('mlCatMove', { c: l }), move: (key, at) => { ids.splice(at, 0, ...ids.splice(ids.indexOf(key), 1)); keep(ids); say(); } });
    const say = (): void => { count.textContent = nWorks(chosen().length); go.disabled = !use!.size; list.set(ids.map((id) => { const s = by.get(id)!; return { key: id, label: s.name, body: [face(s.name, s.icon), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, s.name), h('small', null, langName(s.lang)))], tail: [onOff(s.name, use!.has(id), (on) => { if (on) use!.add(id); else use!.delete(id); keep(ids); go.disabled = !use!.size; })] }; })); };
    const extra = h('input', { type: 'text', value: run.extra, placeholder: t('mlExtra'), 'aria-label': t('mlExtra'), dir: 'auto' }); extra.addEventListener('input', () => { run.extra = extra.value; }); const sw = (k: 'furthest' | 'deep' | 'hideNone' | 'hideNoNewer', label: Key, note?: Key): HTMLElement => switchRow(t(label), p[k], (on) => { movePrefs.edit((q) => ({ ...q, [k]: on })); }, note ? t(note) : undefined, k); const part = (k: keyof MoveParts, label: Key): HTMLElement => switchRow(t(label), p.parts[k], (on) => { movePrefs.edit((q) => ({ ...q, parts: { ...q.parts, [k]: on } })); }, undefined, `p_${k}`);
    step.replaceChildren(heading(2, t('mlWhere'), t('mlWhereNote')), h('div', { class: 'ml-cols' }, h('section', { class: 'ml-sec' }, list.el), h('div', null, h('section', { class: 'ml-sec' }, h('h4', null, t('mlHow')), sw('furthest', 'mlFurthest', 'mlFurthestNote'), sw('deep', 'mlDeep', 'mlDeepNote'), sw('hideNone', 'mlHideNone'), sw('hideNoNewer', 'mlHideNoNewer'), h('label', { class: 'mf-field' }, extra)), h('section', { class: 'ml-sec' }, h('h4', null, t('mlComes')), part('chapters', 'mlP_chapters'), part('marks', 'mlP_marks'), part('categories', 'mlCats'), part('note', 'mlP_note'), part('cover', 'mlCover'), part('dropDownloads', 'mlP_drop')))));
    foot.hidden = false; foot.replaceChildren(count, go); say();
  }
  function look(): void {
    const es = chosen(); if (!es.length) return; const p = movePrefs.get(), srcs = order().filter((s) => use!.has(s.id)); movePrefs.edit((q) => ({ ...q, sources: srcs.map((s) => s.id) }));
    void (async () => { const infos = await infosFor(es).catch(() => new Map()); run.list?.stop(); run.list = new MoveList(es, infos); to('match'); try { const engine = await engineReady(); await run.list.look({ engine, sources: srcs, langs: readingLangs(), deep: p.deep, furthest: p.furthest, ...(run.extra.trim() ? { extra: run.extra.trim() } : {}) }); } catch (e) { toast(reasonOf((e as { kind?: string }).kind ?? 'source-error'), 'error', 5000); } })();
  }
  const goOn = (): void => { const l = run.list!, p = movePrefs.get(); void engineReady().then((engine) => l.look({ engine, sources: order().filter((s) => (use ? use.has(s.id) : p.sources.includes(s.id))), langs: readingLangs(), deep: p.deep, furthest: p.furthest, ...(run.extra.trim() ? { extra: run.extra.trim() } : {}) })).catch((e) => toast(reasonOf((e as { kind?: string }).kind ?? 'source-error'), 'error', 5000)); };

  /* ---------- side by side ---------- */
  // (Under the veil, which is lifted where it stands once somebody has said who the work is for.)
  const found = (m: EngineManga, s = sources!.get(m.sourceId)): HTMLElement => { const w = s && asAsked(m, s), el = foundCover(m, w && coverOf(w, 'browse') === 'none' ? 'none' : 'show'); if (w) veil(el, w, 'browse'); return el; };
  const upTo = (n: number | undefined, w: Work): string => (n ? partNth(n, w) ?? t('stgChapter', { n: num(n) }) : '');
  function pair(it: MoveItem): HTMLElement {
    const e = it.entry, m = it.pick, title = titleOf(e.work), olds = [...new Set(leaves(e).map(name))], placed = olds.slice(0, 2).join(t('mlComma')) + (olds.length > 2 ? ` +${num(olds.length - 2)}` : ''), more = m && it.top !== undefined && m.top !== undefined ? Math.floor(m.top) - Math.floor(it.top) : 0; const now = h('div', { class: 'ml-now' }, cover({ key: e.workKey, work: e.work, title }), h('span', { class: 'ml-two' }, h('span', { dir: 'auto' }, title), h('small', { dir: 'auto' }, placed), h('small', null, upTo(it.top, e.work))));
    const there = m ? h('button', { type: 'button', class: 'ml-to', 'aria-label': t('mlOthers'), onclick: () => others(it) }, found(m.manga), h('span', { class: 'ml-two' }, h('span', { dir: 'auto' }, m.manga.title), h('small', { dir: 'auto' }, name(m.ref.sourceId)), h('small', { class: more > 0 ? 'up' : more < 0 ? 'less' : null }, upTo(m.top, e.work) || nChapters(m.chapters), more ? h('b', null, ` ${more > 0 ? '+' : '−'}${num(Math.abs(more))}`) : null), m.sure ? null : h('small', { class: 'ml-unsure' }, t('mlUnsure'))))
      : it.state === 'looking' ? h('div', { class: 'ml-to wait' }, h('span', { class: 'spinner' }), h('span', null, t('mlLooking'))) : it.state === 'none' ? h('div', { class: 'ml-to none' }, h('span', null, it.why ? reasonOf(it.why) : t('mlNoMatch')), it.why ? button(t('retry'), () => { run.list!.again(it.key); goOn(); }, { small: true, id: 'retry' }) : null, button(t('mlByHand'), () => search(it), { small: true, id: 'hand' })) : h('div', { class: 'ml-to wait' }, h('span', { class: 'ml-dim' }, t('mlWaits')));
    return h('div', { class: `ml-pair ${it.state}${it.on ? ' on' : ''}`, 'data-key': it.key }, now, h('span', { class: 'ml-arrow', 'aria-hidden': 'true' }, icon('arrowRight')), there, m ? onOff(t('mlTakeIt', { t: title }), it.on, (on) => run.list!.turn(it.key, on)) : iconButton('close', t('mlLeaveOut'), () => run.list!.leaveOut(it.key)));
  }
  function match(): void {
    const l = run.list!; const bar = h('div', { class: 'ml-strip' }), head = heading(3, t('mlCheckThem')); grid = null; const box = h('div'); step.replaceChildren(head, bar, box); foot.hidden = false; const count = h('span', { class: 'grow' }), copy = button(t('mlCopy'), () => void take('copy'), { id: 'copy' }), move = button(t('mlMoveIt'), () => void take('move'), { kind: 'primary', id: 'move' }); foot.replaceChildren(count, copy, move);
    const say = (): void => {
      raf = 0; if (gone || run.step !== 'match' || run.list !== l) return; const list = l.shown(movePrefs.get()), on = l.items.filter((x) => x.on).length, found = l.items.filter((x) => x.state === 'found').length; bar.hidden = !l.busy && l.done >= l.items.length; bar.replaceChildren(h('span', { class: 'grow' }, t('mlLookedAt', { a: num(l.done), b: num(l.items.length) }), h('small', null, t('mlFoundN', { n: num(found) }))), l.busy ? button(t('mlStop'), () => l.stop(), { kind: 'text', small: true, id: 'stop' }) : button(t('mlGoOnCheck'), goOn, { kind: 'text', small: true, id: 'go' }), h('i', { class: 'ml-prog', style: { '--p': String(l.items.length ? l.done / l.items.length : 0) } }));
      if (taking) count.replaceChildren(h('span', { class: 'spinner' })); else count.textContent = on ? t('mlPicked', { n: num(on) }) : ''; copy.disabled = move.disabled = taking || !on; if (!list.length) { grid = null; box.replaceChildren(l.busy ? h('p', { class: 'ml-dim' }, t('mlLooking')) : stateBlock('search', t('mlNoneFound'), null, button(t('mlOtherExt'), () => to('where')))); return; } if (grid) grid.vg!.set(list, pair); else { grid = vgrid(list, { cls: 'ml-pairs', card: pair, estimate: 132 }); box.replaceChildren(grid); }
    };
    hurry = say; offList?.(); offList = l.on(() => { if (!raf) raf = requestAnimationFrame(say); }); say();
  }
  /** What else was found for a work, and the way to look for it oneself. */
  function others(it: MoveItem): void {
    const all = [it.looked?.best, ...(it.looked?.others ?? []), it.pick].filter((m, i, l): m is Match => !!m && l.findIndex((x) => x?.ref.sourceId === m.ref.sourceId && x.ref.url === m.ref.url) === i); const sh = openSheet(titleOf(it.entry.work), t('close')); sh.el.classList.add('ml-sheet');
    sh.body.append(h('div', { class: 'ml-rows' }, ...all.map((m) => h('button', { type: 'button', class: `ml-mi ml-res${m === it.pick ? ' on' : ''}`, onclick: () => { run.list!.choose(it.key, m); sh.close(); } }, found(m.manga), h('span', { class: 'grow ml-two' }, h('span', { dir: 'auto' }, m.manga.title), h('small', { dir: 'auto' }, [name(m.ref.sourceId), upTo(m.top, it.entry.work), nChapters(m.chapters)].filter(Boolean).join(' · '))), m === it.pick ? icon('check') : null))));
    sh.actions.append(button(t('mlLeaveOut'), () => { sh.close(); run.list!.leaveOut(it.key); }, { kind: 'text' }), button(t('mlByHand'), () => { sh.close(); search(it); }, { icon: 'search' }));
  }
  function search(it: MoveItem): void {
    const srcs = order(), first = srcs.filter((s) => use?.has(s.id)); let at = (first[0] ?? srcs[0])?.id ?? '', stop: AbortController | null = null; const sh = openSheet(t('mlByHand'), t('close'), { onClose: () => stop?.abort() }); sh.el.classList.add('ml-sheet', 'ml-hand'); const field = h('input', { type: 'search', value: shownTitle(it.entry.work, { lang: getLang() }), 'aria-label': t('mlByHand'), dir: 'auto', enterkeyhint: 'search' }), out = h('div', { class: 'ml-hits' }), chips = h('div', { class: 'ml-chips' });
    const go = async (): Promise<void> => {
      stop?.abort(); const c = (stop = new AbortController()); for (const b of chips.children) b.classList.toggle('on', (b as HTMLElement).dataset.id === at); const q = field.value.trim(); if (!q || !at) return; out.replaceChildren(h('span', { class: 'spinner' }));
      try { const e = await engineReady(), s = sources!.get(at)!, r = itemsShown((await e.search(at, q, 1, undefined, c.signal)).items, s).filter((m) => mayJoin(it.entry.work, m, s)); if (c.signal.aborted) return; out.replaceChildren(...(r.length ? r.slice(0, 60).map((m) => h('button', { type: 'button', class: 'ml-hit', onclick: () => void pick(m, s) }, found(m, s), h('span', { dir: 'auto' }, m.title))) : [stateBlock('search', t('mlNoMatch'), null)])); }
      catch (e) { if (!c.signal.aborted) out.replaceChildren(stateBlock('alert', reasonOf((e as { kind?: string }).kind ?? 'source-error'), null, button(t('retry'), () => void go()))); }
    };
    const pick = async (m: EngineManga, s: EngineSource): Promise<void> => { const c = stop!; out.replaceChildren(h('span', { class: 'spinner' })); let x: { chapters?: number; top?: number } = {}; try { const e = await engineReady(), list = await e.chapters(s.id, m.url, c.signal); if (wouldGo(it.entry.work, list.map((y) => y.name))) { void go(); return; } const rows = buildChapters({ lists: [{ sourceId: s.id, title: m.title, chapters: list, ...(s.lang !== 'all' && s.lang !== 'multi' ? { lang: s.lang } : {}) }] }).rows; x = { chapters: rows.length, top: Math.max(0, ...rows.map((r) => r.number ?? 0)) || undefined }; } catch { /* its list can wait */ } if (c.signal.aborted) return; run.list!.choose(it.key, byHand(m, { ...x, adult: s.warning === 'adult' })); sh.close(); };
    chips.append(...[...first, ...srcs.filter((s) => !first.includes(s))].slice(0, 30).map((s) => h('button', { type: 'button', class: 'chip', 'data-id': s.id, onclick: () => { at = s.id; void go(); } }, s.name))); sh.body.append(h('form', { onsubmit: (e: Event) => { e.preventDefault(); void go(); } }, h('label', { class: 'mf-field' }, icon('search'), field)), chips, out); void go();
  }
  async function take(how: 'move' | 'copy'): Promise<void> {
    // (Once: a second tap would take what was just moved for what there was before.)
    const l = run.list!; if (taking) return; taking = true; l.stop(); hurry(); const parts = movePrefs.get().parts; const old = [...new Set(l.items.flatMap((x) => leaves(x.entry)))]; const r = await takeOver(l.items, { how, from: old, parts }, { library: libraryPort, dropDownloads: (work, ids) => { const e = libraryPort.get(work); if (e) void takeOut(jobsOf(e.work).filter((j) => ids.some((id) => j.release.places.some((p) => p.sourceId === id))).map((j) => j.id)).commit(); } }).catch(() => null); taking = false;
    if (!r) { toast(t('mlFull'), 'error', 5000); if (!gone) draw(); return; } if (run.list === l) { run.result = { n: r.n, how, undo: r.undo, left: l.items.filter((x) => !x.on).map((x) => x.entry) }; to('done'); } offerUndo(t(how === 'move' ? 'mlMoved' : 'mlCopied', { n: nWorks(r.n) }), async () => { await r.undo(); if (!gone && run.step === 'done' && run.list === l) to('match'); });
  }
  function done(): void {
    const r = run.result!; foot.hidden = true; const end = (): void => { run.list?.stop(); run = fresh(); back('/manga/library'); };
    step.replaceChildren(h('div', { class: 'empty ml-empty' }, h('div', { class: 'glyph', 'aria-hidden': 'true' }, icon('check')), h('h2', null, t(r.how === 'move' ? 'mlMoved' : 'mlCopied', { n: nWorks(r.n) })), r.left.length ? h('p', null, counted(r.left.length, 'mlStay1', 'mlStayN')) : null, h('div', { class: 'actions' }, r.left.length ? button(t('mlOtherExt'), () => { run = { ...fresh(), step: 'where', picked: new Set(r.left.map((e) => e.workKey)), given: run.given, from: run.from }; use = null; draw(); }, { id: 'rest' }) : null, button(t('done'), end, { kind: 'primary', id: 'done' }))));
  }
  function draw(): void { if (gone || !sources) return; offList?.(); offList = null; if (run.step === 'match' && !run.list) run.step = 'from'; if (run.step === 'done' && !run.result) run.step = 'from'; host.dataset.step = run.step; ({ from, works, where, match, done })[run.step](); }
  // (Back goes one step back, not out of the page.)
  const before: Partial<Record<Step, Step>> = { works: 'from', where: 'works', match: 'where' }; const stepBack = (): boolean => { const s = run.given && run.step === 'where' ? undefined : before[run.step]; if (!s) return false; run.list?.stop(); to(s); return true; };
  page.bar.querySelector('button')!.addEventListener('click', (e) => { if (stepBack()) { e.stopImmediatePropagation(); e.preventDefault(); } }, true); const unBack = onBack(stepBack, 'drill', 'manga-move');
  step.replaceChildren(h('div', { class: 'ml-waitpage' }, h('span', { class: 'spinner' }))); foot.hidden = true;
  // (Without the extensions at hand every one of them would look as if it were gone.)
  const begin = async (): Promise<void> => {
    try { const e = await engineReady(), all = (await e.sources()).map((s) => s.id), m = await readSources(); if (gone) return; installed = new Set(all); sources = m; draw(); }
    catch (e) { if (gone) return; sources = null; foot.hidden = true; step.replaceChildren(stateBlock('alert', reasonOf((e as { kind?: string }).kind ?? 'source-error'), null, button(t('retry'), () => { step.replaceChildren(h('div', { class: 'ml-waitpage' }, h('span', { class: 'spinner' }))); void begin(); }, { id: 'retry' }))); }
  };
  void begin(); const off = onPolicyChange(() => { use = null; run.list?.stop(); if (run.step !== 'done') run = fresh(); void begin(); });
  return () => { gone = true; off(); unBack(); offList?.(); cancelAnimationFrame(raf); page.end(); };
}
