// The sheets of a manga's page: its place in the library (categories), his entry of it on AniList when he tracks it there
// (status, score, chapters, dates; which entry it is: trackSheets.ts), the
// extensions that have the manga, how its chapter list is shown, the groups left out, and the menus.
import { t } from '../../i18n';
import * as al from '../../anilist';
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { favStar } from '../../ui/favStar';
import { offerUndo } from '../../ui/undo';
import { entryNow, entrySeen, pendingManga, trackingOn, type AlMangaEntry, type EntryChange } from '../../manga/alManga';
import type { Feed, FeedSource } from '../../manga/chapterFeed';
import type { ChapterTable } from '../../manga/chapters';
import { infoOf, setOwnInterval } from '../../manga/known';
import { addCategory, categories, libraryEntry, removeFromLibrary, setCategories } from '../../manga/library';
import { markedRead } from '../../manga/jobHabits';
import { editEntry, entryWork, markThese, noteEntry, stopTracking, trackedId, unreadUpTo, untrack } from '../../manga/sync';
import { mangaPrefs } from '../../manga/prefs';
import type { Lang, Work } from '../../manga/types';
import { FILTERS, ORDERS, plainView, setsOf, type ListView } from '../../manga/workStore';
import type { LangSpan } from '../../manga/workRows';
import { askSign } from './askSign';
import { nParts } from './partUi';
import { face, iso, isPc, langName, nChapters, num, rowButton, switchRow, toggle, type Key } from './workUi';

export const sheet = (title: string, sub: string, o: Parameters<typeof openSheet>[2] = {}): ReturnType<typeof openSheet> => { const sh = openSheet(title, t('close'), o); sh.el.classList.add('mw-sheet'); if (sub) sh.el.querySelector('.sheet-head h3')?.append(h('small', { dir: 'auto' }, sub)); return sh; };
const part = (title: string, ...kids: (Node | null)[]): HTMLElement => h('section', { class: 'mw-part' }, title ? h('h4', null, title) : null, ...kids);
export interface MenuItem { icon: string; label: string; run: () => void; on?: boolean; danger?: boolean; /** How many, how large. */ end?: string }
/** Beside the pointer on a computer, a sheet from the bottom on a phone. */
export function menu(title: string, items: (MenuItem | null | false)[], at?: Event): void {
  const sh = openSheet(title, t('close'), { ...(isPc() && at ? { at } : {}), stack: !!document.querySelector('.sheet') }); sh.el.classList.add('mw-menu', 'p12-solid');
  sh.body.append(h('div', { class: 'dest-list' }, ...items.filter((x): x is MenuItem => !!x).map((x) => rowButton(x.icon, x.label, () => { sh.close(); x.run(); }, { danger: x.danger, end: x.on ? icon('check') : x.end ? h('small', { class: 'mw-count' }, x.end) : null }))));
}

/* ---------- the library ---------- */
const STATUS: Record<al.AlStatus, Key> = { CURRENT: 'mwStReading', PLANNING: 'mwStPlan', COMPLETED: 'mwStDone', PAUSED: 'mwStPaused', DROPPED: 'mwStDropped', REPEATING: 'mwStAgain' };
export const statusName = (s: string | undefined): string => (s && s in STATUS ? t(STATUS[s as al.AlStatus]) : '');
const dateText = (d: al.AlDate | undefined): string => (d?.year ? `${d.year}-${String(d.month ?? 1).padStart(2, '0')}-${String(d.day ?? 1).padStart(2, '0')}` : '');
const dateFrom = (s: string): al.AlDate => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return m ? { year: +m[1], month: +m[2], day: +m[3] } : { year: null, month: null, day: null }; };
export interface LibraryAsk { work: Work; title: string; table: () => ChapterTable | undefined; changed: () => void }
/** Its state on AniList as far as it is known here; '' when he does not track it, or nothing is known. */
export const trackedState = (w: Work): string => { const id = trackedId(w); return id && trackingOn() ? statusName(pendingManga()[id]?.change.status ?? libraryEntry(w)?.al?.status) : ''; };
/** His entry of a manga he tracks. It is asked for when this is opened, and what he changes is sent then; nothing else is. */
export function trackSheet(o: LibraryAsk): void {
  const id = trackedId(o.work); if (!id) { void import('./trackSheets').then((m) => m.pickSheet(o)); return; } const stop = new AbortController();
  let pending: EntryChange = {}, going: EntryChange = {}, timer = 0, sending: Promise<void> = Promise.resolve(), asking = false; /** Has anybody told what stands there? */ let known = entrySeen(id, 6e4) !== undefined; const entryOf = (): AlMangaEntry | null | undefined => (known ? entrySeen(id, Infinity) : undefined);
  const flush = (): Promise<void> => { clearTimeout(timer); const change = pending; pending = {}; if (!Object.keys(change).length) return sending; going = { ...going, ...change };
    return (sending = sending.then(async () => { try { const r = await editEntry(o.work, change, entryOf(), id); known ||= !!r.entry && r.sent; const n = box.querySelector<HTMLInputElement>('[type=number]'); if (n && r.entry && change.progress !== undefined && n.value === String(change.progress)) n.value = String(r.entry.progress); if (!r.sent) toast(t('mwKept'), 'info', 3500); } catch { toast(t('mwEntryFail'), 'error', 5000); } going = {}; o.changed(); draw(); })); };
  /** What stood there before «Completed» filled in the rest: he may have tapped the wrong one. */ let before: EntryChange | null = null;
  const stand = (s: al.AlStatus, e: Partial<AlMangaEntry>): EntryChange => {
    if (s !== 'COMPLETED') { const back = before; before = null; return { ...back, status: s }; } if (e.status === 'COMPLETED') return { status: s };
    // (Its length counts only once the work itself is over. The day is his to say where nobody knows whether one stands there.)
    const w = entryWork(o.work), over = w.status === 'finished', known = entryOf() !== undefined; const all: EntryChange = { ...(over && w.chapters && w.chapters > (e.progress ?? 0) ? { progress: w.chapters } : {}), ...(over && w.volumes && w.volumes > (e.volumes ?? 0) ? { volumes: w.volumes } : {}), ...(known && !e.completedAt?.year ? { completedAt: al.today() } : {}) };
    before = known ? { ...(all.progress !== undefined ? { progress: e.progress ?? 0 } : {}), ...(all.volumes !== undefined ? { volumes: e.volumes ?? 0 } : {}), ...(all.completedAt ? { completedAt: dateFrom('') } : {}) } : null; return { ...all, status: s };
  };
  /** A tap on a button while a number or a day is being written: that is done, and the sheet may be drawn anew. */
  const loose = (): void => { const x = document.activeElement; if (x instanceof HTMLInputElement && box.contains(x)) x.blur(); };
  const edit = (c: EntryChange): void => { pending = { ...pending, ...c }; clearTimeout(timer); timer = window.setTimeout(() => void flush(), 700); };
  const sh = sheet('AniList', ' ', { onClose: () => { stop.abort(); void flush(); } }); const box = h('div', { class: 'mw-lib mw-mine' }), name = sh.el.querySelector<HTMLElement>('.sheet-head h3 small'); sh.body.append(box);
  /** Which entry this is, by its own name: he may have picked a wrong one. */ const called = (): void => { if (name) { name.textContent = entryWork(o.work).title ?? (id === o.work.ids.al ? o.title : ''); name.hidden = !name.textContent; } };
  const ask = (): void => { if (asking) return; asking = true; draw(); void entryNow(id, { signal: stop.signal }).then((e) => { known = true; noteEntry(o.work, id, e); o.changed(); }).catch(() => undefined).then(() => { asking = false; draw(); }); };
  const held = (): boolean => { const x = document.activeElement; return box.contains(x) && x instanceof HTMLInputElement && x.type !== 'checkbox'; };
  const draw = (): void => { called(); if (sh.el.isConnected && !held()) box.replaceChildren(...drawEntry()); };
  // (What had waited was sent, or refused, while this is open.)
  window.addEventListener('kt-manga-al', (ev) => { const d = (ev as CustomEvent<{ sent?: number; refused?: number } | undefined>).detail; if (d?.sent === id || d?.refused === id) draw(); }, { signal: stop.signal });
  const stopNow = async (): Promise<void> => { loose(); await flush(); const undo = stopTracking(o.work); sh.close(); o.changed(); offerUndo(t('mwStopped'), () => { undo(); o.changed(); }); };
  /** Off his AniList list, and only that: the library here keeps the work. */
  const untie = async (): Promise<void> => {
    loose(); await flush(); const e = entryOf(); if (!e?.id) return;
    const x = untrack(o.work, e); sh.close(); o.changed();
    offerUndo(t('mwOffAlDone'), () => { x.undo(); o.changed(); }, undefined, { commit: () => x.commit().catch(() => toast(t('mwEntryFail'), 'error', 5000)).then(() => o.changed()) });
  };
  const markUp = (l: ReturnType<typeof unreadUpTo>): void => { loose(); const undo = markThese(o.work, l); if (!undo) { toast(t('mbkRoom'), 'error'); return; } markedRead(o.work, l); o.changed(); draw(); offerUndo(t('mwDidRead', { n: num(l.length) }), () => { undo(); o.changed(); draw(); }); };
  /** As long as nobody has told what stands there, nothing is drawn as if it were known: only what was seen of it last. */
  const drawEntry = (): Node[] => {
    const entry = entryOf(), last = libraryEntry(o.work)?.al, blank = entry === undefined, wait = blank && asking, e = { ...(blank ? { status: last?.status, progress: last?.progress, volumes: last?.progressVolumes } : entry), ...pendingManga()[id]?.change, ...going, ...pending } as Partial<AlMangaEntry>, left = wait || !e.progress ? [] : unreadUpTo(o.work, e.progress, o.table());
    const said = (v: number | undefined): string => (v ? num(v) : blank && v === undefined ? '–' : t('mwNoScore')), f = al.user()?.scoreFormat ?? 'POINT_10', its = entryWork(o.work), most = (its.status === 'finished' && its.chapters) || 99_999, max = al.scoreMax(f), step = al.scoreStep(f), out = h('output', null, wait ? '' : said(e.score));
    const all = h('div', { class: `mw-entry ${wait ? 'mw-pend' : ''}`, ...(wait ? { 'aria-busy': 'true', inert: true } : {}) }, part(t('mwState'), h('div', { class: 'mw-chips' }, ...al.AL_STATUSES.map((s) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(e.status === s), 'data-status': s, onclick: () => { loose(); edit(stand(s, { ...e, ...pending })); draw(); } }, t(STATUS[s]))))),
      part(t('mwScore'), h('div', { class: 'mw-score' }, h('input', { type: 'range', min: 0, max, step, value: e.score ?? 0, 'aria-label': t('mwScore'), oninput: (ev: Event) => { const v = Number((ev.target as HTMLInputElement).value); out.textContent = said(v); edit({ score: v }); } }), out)),
      h('div', { class: 'mw-dates' }, h('label', null, h('span', null, t('chapters')), h('input', { type: 'number', inputmode: 'numeric', class: 'input', min: 0, step: 1, max: most, dir: 'ltr', value: blank && e.progress === undefined ? '' : e.progress ?? 0, onchange: (ev: Event) => { const i = ev.target as HTMLInputElement; if (!Number.isFinite(i.valueAsNumber)) return; const v = Math.min(most, Math.max(0, Math.floor(i.valueAsNumber))); i.value = String(v); if (before) delete before.progress; edit({ progress: v }); } }))),
      left.length ? h('button', { type: 'button', class: 'btn tonal mw-wide mw-upto', 'data-act': 'upto', onclick: () => markUp(left) }, icon('checks'), t('mwUpTo', { n: num(e.progress!) })) : null,
      h('div', { class: 'mw-dates' }, ...(['startedAt', 'completedAt'] as const).map((k) => h('label', null, h('span', null, t(k === 'startedAt' ? 'mwStarted' : 'mwFinished')), h('input', { type: 'date', class: 'input', value: dateText(e[k]), onchange: (ev: Event) => { if (before) delete before[k]; edit({ [k]: dateFrom((ev.target as HTMLInputElement).value) }); } })))),
      switchRow(t('mwPrivate'), null, !!e.private, (on) => edit({ private: on })));
    const foot = h('div', { class: 'dest-list mw-track-foot' }, rowButton('search', t('mwOther'), () => { loose(); void flush(); sh.close(); void import('./trackSheets').then((m) => m.pickSheet(o)); }, { cls: 'mw-track-other' }), rowButton('close', t('mwStop'), () => void stopNow(), { sub: t('mwStopNote'), cls: 'mw-track-stop' }),
      entry?.id ? rowButton('trash', t('mwOffAl'), () => void untie(), { danger: true, cls: 'mw-track-off' }) : null);
    return blank && !wait ? [h('div', { class: 'mw-unknown', role: 'status' }, icon('info'), h('p', { class: 'grow' }, t('mwEntryUnknown')), h('button', { type: 'button', class: 'btn small tonal', onclick: ask }, t('tryAgain'))), all, foot] : [all, foot];
  };
  draw(); if (!known) ask();
}
export function librarySheet(o: LibraryAsk): void {
  const sh = sheet(t('mwLibTitle'), o.title), box = h('div', { class: 'mw-lib' }); sh.body.append(box);
  const draw = (): void => {
    const mine = libraryEntry(o.work), cats = categories(), has = new Set(mine?.category ?? []); const kids: (Node | null)[] = [];
    // (In its place only when he has switched tracking on: Manga's settings.)
    if (trackingOn()) kids.push(rowButton('list', trackedId(o.work) ? 'AniList' : t('mwTrackAl'), () => { sh.close(); trackSheet(o); }, { sub: trackedId(o.work) ? trackedState(o.work) || t('mwTracked') : null, end: icon('chevronRight'), cls: 'mw-card mw-track-row' })); else if (mangaPrefs().tracking && !al.linked()) kids.push(rowButton('link', t('mwSignIn'), () => { sh.close(); void import('../anilistLink').then((m) => m.anilistSignIn(() => o.changed())); }, { cls: 'mw-card' }));
    const input = h('input', { type: 'text', class: 'input', maxlength: 60, placeholder: t('mwNewCat'), 'aria-label': t('mwNewCat'), enterkeyhint: 'done' }) as HTMLInputElement; const add = (): void => { const c = addCategory(input.value); input.value = ''; input.blur(); if (c) { setCategories([o.work], [...has, c.id]); o.changed(); draw(); } };
    kids.push(part(t('mwCats'), cats.length ? h('div', { class: 'mw-chips' }, ...cats.map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(has.has(c.id)), onclick: () => { if (has.has(c.id)) has.delete(c.id); else has.add(c.id); setCategories([o.work], [...has]); o.changed(); draw(); } }, h('span', { dir: 'auto' }, c.name)))) : null,
      h('form', { class: 'mw-newcat', onsubmit: (ev: Event) => { ev.preventDefault(); add(); } }, input, iconButton('plus', t('mwNewCat'), add))),
      h('button', { type: 'button', class: 'btn danger mw-wide', onclick: () => { sh.close(); const undo = removeFromLibrary(o.work); o.changed(); offerUndo(t('mwRemoved'), () => { undo(); o.changed(); }); } }, icon('trash'), t('mwRemove')));
    box.replaceChildren(...kids.filter((x): x is Node => !!x));
  };
  draw();
}

/* ---------- the extensions that have it ---------- */
export interface ExtDo { feed: () => Feed; spans: (sourceId: string) => LangSpan[]; use: (id: string, on: boolean) => void; prefer: (id: string, on: boolean) => void; open: (s: FeedSource) => void; again: (id?: string) => void; /** The others in his languages, then those of the other languages. */ rest: () => void; is: (s: FeedSource, url: string, yes: boolean) => void; drop: (s: FeedSource) => void; done: () => void; /** The language it first came out in, asked for too or not. */ raw?: { lang: Lang; on: () => boolean; set: (on: boolean) => void } }
export function extensionSheet(work: Work, title: string, o: ExtDo): { refresh: () => void; close: () => void } {
  const sh = sheet(t('mwExtTitle'), title, { onClose: () => o.done() }); const box = h('div', { class: 'mw-exts' }), head = h('div', { class: 'mw-ext-bar', role: 'status' }); sh.body.append(head, ...(o.raw ? [switchRow(t('mwTagRaw'), langName(o.raw.lang), o.raw.on(), o.raw.set)] : []), box); let sig = ''; const sign = askSign(), said = h('span');
  const act = (label: string, run: () => void, cls = 'tonal'): HTMLElement => h('button', { type: 'button', class: `btn small ${cls}`, onclick: run }, label);
  const refresh = (): void => {
    if (!sh.el.isConnected) return; const f = o.feed(), first = setsOf(work).first ?? []; const s = JSON.stringify([f.asked, f.of, f.done, f.rest, f.others, f.sources.map((x) => [x.source.id, x.state, x.off, x.count, x.maybe?.length]), first]); if (s === sig) return; sig = s;
    const row = (x: FeedSource, sub: string | Node, end: Node | null, more = false): HTMLElement => h('div', { class: `mw-ext ${x.off ? 'off' : ''}`, 'data-src': x.source.id }, face(x.source, 'big'), h('span', { class: 'grow mw-two' }, h('span', { class: 'mw-up-name' }, h('b', { dir: 'auto' }, x.source.name), first[0] === x.source.id && !x.off ? h('span', { class: 'mw-badge' }, t('mwPreferred')) : null), h('small', { dir: 'auto' }, sub)),
      more ? iconButton('more', `${t('more')}: ${x.source.name}`, (e?: Event) => menu(x.source.name, [!x.off && { icon: 'pin', label: t('mwPrefer'), on: first[0] === x.source.id, run: () => { o.prefer(x.source.id, first[0] !== x.source.id); refresh(); } }, { icon: 'external', label: t('mwOpenPage'), run: () => o.open(x) }, { icon: 'refresh', label: t('mwAskAgain'), run: () => o.again(x.source.id) }, { icon: 'minus', label: t('mwNotThis'), danger: true, run: () => { o.drop(x); refresh(); } }], e)) : null, end);
    const use = (x: FeedSource): HTMLElement => h('label', { class: 'mw-sw' }, toggle(!x.off, (on) => { o.use(x.source.id, on); refresh(); }, x.source.name));
    const langs = (x: FeedSource): string => { const l = o.spans(x.source.id); return l.length ? l.slice(0, 3).map((y) => `${iso(langName(y.lang))} ${y.first === undefined ? num(y.count) : y.first === y.last ? num(y.first) : `${num(y.first)}–${num(y.last!)}`}`).join(' · ') + (l.length > 3 ? ` +${num(l.length - 3)}` : '') : f.table.parts ? nParts(x.count) : nChapters(x.count); };
    const at = (x: FeedSource): number => { const i = first.indexOf(x.source.id); return i < 0 ? 99 : i; };
    const has = f.sources.filter((x) => x.state === 'ok' && (x.count || x.off)).sort((a, b) => at(a) - at(b)), you = f.sources.filter((x) => x.state === 'check' || x.maybe?.length), bad = f.sources.filter((x) => x.state === 'failed' || x.state === 'resting'), none = f.sources.filter((x) => x.state === 'none' || (x.state === 'ok' && !x.count && !x.off));
    if (!f.done) { sign.set(f.asked, f.of); said.textContent = t('mwAsking', { a: num(f.asked), n: num(f.of) }); if (!sign.el.isConnected) head.replaceChildren(sign.el, said); } head.hidden = f.done;
    const maybe = (x: FeedSource): HTMLElement => h('div', { class: 'mw-maybe' }, row(x, t('mwMaybeSame'), null), ...(x.maybe ?? []).slice(0, 8).map((m) => h('div', { class: 'mw-maybe-one' }, h('span', { class: 'grow', dir: 'auto' }, m.title), act(t('mwYesThis'), () => o.is(x, m.url, true)), iconButton('close', `${t('mwNotThis')}: ${m.title}`, () => o.is(x, m.url, false)))));
    const list = (title: string, kids: HTMLElement[]): HTMLElement | null => (kids.length ? part(title, ...kids) : null);
    const y = sh.body.scrollTop; box.replaceChildren(...[
      list(t('mwGrpYou'), you.map((x) => (x.maybe?.length ? maybe(x) : row(x, t('mwStCheck'), act(t('mwOpenSite'), () => o.open(x)))))),
      list(t('mwGrpUse'), has.map((x) => row(x, x.off ? t('mwStOff') : langs(x), use(x), true))),
      list(t('mwStFailed'), bad.map((x) => row(x, x.state === 'resting' ? t('mwStRests') : x.source.home.replace(/^https?:\/\/(www\.)?|\/.*$/g, ''), act(t('retry'), () => o.again(x.source.id))))),
      none.length ? part(t('mwGrpNone'), h('p', { class: 'mw-dim', dir: 'auto' }, none.map((x) => x.source.name).join(' · '))) : null,
    ].filter((x): x is HTMLElement => !!x)); sh.body.scrollTop = y;
    sh.actions.replaceChildren(...(f.done && (f.rest || f.others) ? [h('button', { type: 'button', class: 'btn tonal mw-rest', onclick: () => o.rest() }, `${t(f.rest ? 'mwFindMore' : 'mgsOtherLangs')} (${num(f.rest || f.others)})`)] : []), h('button', { type: 'button', class: 'btn tonal', disabled: !f.done, onclick: () => o.again() }, icon('refresh'), t('mwAskAgain')));
  };
  refresh(); return { refresh, close: () => sh.close() };
}

/* ---------- how the list is shown ---------- */
const NAME: Record<typeof FILTERS[number], Key> = { unread: 'mwUnread', downloaded: 'mwDownloaded', marked: 'mwMarked' }, BY: Record<typeof ORDERS[number], Key> = { number: 'mwByNumber', source: 'mwBySource', date: 'mwByDate' };
export function viewSheet(v0: ListView, o: { set: (v: ListView) => void; asDefault: (v: ListView) => void; groups: (() => void) | null }): void {
  let v = v0; const sh = sheet(t('mwListTitle'), ''); const box = h('div', { class: 'mw-lib' }); sh.body.append(box); const put = (p: Partial<ListView>): void => { v = { ...v, ...p }; o.set(v); draw(); };
  const seg = <T extends string>(label: string, all: [T, string][], now: T, pick: (x: T) => void): HTMLElement => part(label, h('div', { class: 'segmented', role: 'group', 'aria-label': label }, ...all.map(([k, n]) => h('button', { type: 'button', 'aria-pressed': String(k === now), 'data-v': k, onclick: () => pick(k) }, n))));
  const draw = (): void => { const had = (document.activeElement as HTMLElement | null)?.dataset?.v; box.replaceChildren(
    part(t('mwShow'), h('div', { class: 'mw-chips' }, ...FILTERS.map((k) => { const s = v.filter[k]; return h('button', { type: 'button', class: `chip mw-tri ${s === -1 ? 'out' : ''}`, 'aria-pressed': String(s === 1), 'data-v': k, 'aria-label': s === -1 ? t('mwWithout', { x: t(NAME[k]) }) : t(NAME[k]), onclick: () => { const f = { ...v.filter }; if (s === 1) f[k] = -1; else if (s === -1) delete f[k]; else f[k] = 1; put({ filter: f }); } }, s ? icon(s === 1 ? 'check' : 'minus') : null, h('span', null, t(NAME[k]))); })), h('p', { class: 'mw-dim' }, t('mwTwice'))),
    seg(t('mwSortBy'), ORDERS.map((k) => [k, t(BY[k])]), v.by, (by) => put({ by })), h('div', { class: 'segmented mw-gap', role: 'group' }, ...([false, true] as const).map((up) => h('button', { type: 'button', 'aria-pressed': String(v.up === up), 'data-v': up ? 'up' : 'down', onclick: () => put({ up }) }, t(up ? 'epSortOldest' : 'epSortNewest')))),
    switchRow(t('mwNames'), null, v.names, (names) => put({ names })), o.groups ? rowButton('user', t('mnmGroups'), () => { sh.close(); o.groups!(); }, { end: icon('chevronRight') }) : h('span')); if (had) box.querySelector<HTMLElement>(`[data-v="${had}"]`)?.focus({ preventScroll: true }); };
  draw(); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { v = plainView(); o.set(v); draw(); } }, t('reset')), h('button', { type: 'button', class: 'btn tonal', onclick: () => { o.asDefault(v); toast(t('mwDefaultDone')); } }, t('mwDefault')));
}
export function groupsSheet(title: string, all: { name: string; langs: string[]; n: number }[], out: ReadonlySet<string>, keyOf: (name: string) => string, set: (name: string, on: boolean) => void): void {
  const sh = sheet(t('mnmGroups'), title); sh.body.append(h('p', { class: 'mw-dim' }, t('mwGroupsNote')), h('div', { class: 'mw-lib' }, ...all.map((g) => h('div', { class: 'fav-line' }, switchRow(g.name, `${g.langs.map(langName).join(' · ')} · ${nChapters(g.n)}`, !out.has(keyOf(g.name)), (on) => set(g.name, on)), favStar('manga', [g.name])))));
}
export async function everySheet(work: Work, title: string): Promise<void> {
  const own = (await infoOf(work.key)).own ?? 0; const sh = sheet(t('mwEvery'), title); const line = (n: number): string => (n === 0 ? t('mwEveryAuto') : n === 1 ? t('mwEvery1') : t('mwEveryN', { n: num(n) }));
  sh.body.append(h('div', { class: 'dest-list' }, ...[...new Set([0, 1, 2, 3, 7, 14, 28, own])].sort((a, b) => a - b).map((n) => rowButton(n === own ? 'check' : 'clock', line(n), () => { void setOwnInterval(work.key, n || null); sh.close(); }, { cls: n === own ? 'on' : '' }))));
}
/** A number asked for: the list goes there. */
export function goSheet(title: string, last: number, go: (n: number) => boolean, at?: Event): void {
  const sh = openSheet(t('mwGoTo'), t('close'), isPc() && at ? { at } : {}); sh.el.classList.add('mw-sheet', 'mw-goto'); const note = h('p', { class: 'mw-dim', role: 'status' }, title);
  const input = h('input', { type: 'text', inputmode: 'decimal', class: 'input', dir: 'ltr', 'aria-label': t('mwGoTo'), placeholder: `1–${last}`, enterkeyhint: 'go', autocomplete: 'off' }) as HTMLInputElement;
  const run = (e: Event): void => { e.preventDefault(); const raw = input.value.replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/[٫,]/g, '.').trim(), n = Number(raw); if (!raw || !Number.isFinite(n)) return; if (go(n)) sh.close(); else { note.textContent = t('mwGoNone', { n: num(n) }); input.select(); } };
  sh.body.append(h('form', { class: 'mw-goform', onsubmit: run }, input, h('button', { type: 'submit', class: 'btn primary' }, t('mwGo'))), note); setTimeout(() => input.focus(), 60);
}
