// The sheets of a manga's page: his library entry (categories, and what AniList keeps: status, score, dates), the
// extensions that have the manga, how its chapter list is shown, the groups left out, and the menus.
import { t } from '../../i18n';
import * as al from '../../anilist';
import { h, icon, iconButton, openSheet, toast } from '../../ui/dom';
import { offerUndo } from '../../ui/undo';
import type { AlMangaEntry, EntryChange } from '../../manga/alManga';
import type { Feed, FeedSource } from '../../manga/chapterFeed';
import type { ChapterTable } from '../../manga/chapters';
import { infoOf, setOwnInterval } from '../../manga/known';
import { addCategory, categories, libraryEntry, removeFromLibrary, setCategories } from '../../manga/library';
import { editEntry } from '../../manga/sync';
import type { Work } from '../../manga/types';
import { FILTERS, ORDERS, plainView, setsOf, type ListView } from '../../manga/workStore';
import type { LangSpan } from '../../manga/workRows';
import { nParts } from './partUi';
import { face, isPc, langName, nChapters, num, rowButton, switchRow, toggle, type Key } from './workUi';

const sheet = (title: string, sub: string, o: Parameters<typeof openSheet>[2] = {}): ReturnType<typeof openSheet> => { const sh = openSheet(title, t('close'), o); sh.el.classList.add('mw-sheet'); if (sub) sh.el.querySelector('.sheet-head h3')?.append(h('small', { dir: 'auto' }, sub)); return sh; };
const part = (title: string, ...kids: (Node | null)[]): HTMLElement => h('section', { class: 'mw-part' }, title ? h('h4', null, title) : null, ...kids);
export interface MenuItem { icon: string; label: string; run: () => void; on?: boolean; danger?: boolean }
/** Beside the pointer on a computer, a sheet from the bottom on a phone. */
export function menu(title: string, items: (MenuItem | null | false)[], at?: Event): void {
  const sh = openSheet(title, t('close'), { ...(isPc() && at ? { at } : {}), stack: !!document.querySelector('.sheet') }); sh.el.classList.add('mw-menu', 'p12-solid');
  sh.body.append(h('div', { class: 'dest-list' }, ...items.filter((x): x is MenuItem => !!x).map((x) => rowButton(x.icon, x.label, () => { sh.close(); x.run(); }, { danger: x.danger, end: x.on ? icon('check') : null }))));
}

/* ---------- the library ---------- */
const STATUS: Record<al.AlStatus, Key> = { CURRENT: 'mwStReading', PLANNING: 'mwStPlan', COMPLETED: 'mwStDone', PAUSED: 'mwStPaused', DROPPED: 'mwStDropped', REPEATING: 'mwStAgain' };
export const statusName = (s: string | undefined): string => (s && s in STATUS ? t(STATUS[s as al.AlStatus]) : '');
const dateText = (d: al.AlDate | undefined): string => (d?.year ? `${d.year}-${String(d.month ?? 1).padStart(2, '0')}-${String(d.day ?? 1).padStart(2, '0')}` : '');
const dateFrom = (s: string): al.AlDate => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return m ? { year: +m[1], month: +m[2], day: +m[3] } : { year: null, month: null, day: null }; };
export interface LibraryAsk { work: Work; title: string; entry: () => AlMangaEntry | null | undefined; table: () => ChapterTable | undefined; onEntry: (e: AlMangaEntry) => void; changed: () => void }
export function librarySheet(o: LibraryAsk): void {
  let pending: EntryChange = {}, timer = 0, sending: Promise<void> = Promise.resolve();
  const flush = (): Promise<void> => { clearTimeout(timer); const change = pending; pending = {}; if (!Object.keys(change).length) return sending;
    return (sending = sending.then(async () => { try { const r = await editEntry(o.work, change, o.entry() ?? null, o.table()); o.onEntry(r.entry); if (!r.sent) toast(t('mwKept'), 'info', 3500); } catch { toast(t('mwEntryFail'), 'error', 5000); } draw(); })); };
  const edit = (c: EntryChange): void => { pending = { ...pending, ...c }; clearTimeout(timer); timer = window.setTimeout(() => void flush(), 700); };
  const sh = sheet(t('mwLibTitle'), o.title, { onClose: () => void flush() }); const box = h('div', { class: 'mw-lib' }); sh.body.append(box);
  const draw = (): void => {
    if (!sh.el.isConnected || box.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'checkbox') return;
    const mine = libraryEntry(o.work), e = { ...(o.entry() ?? null), ...pending } as Partial<AlMangaEntry>, cats = categories(), has = new Set(mine?.category ?? []); const kids: (Node | null)[] = [];
    if (al.linked() && o.work.ids.al) {
      const f = al.user()?.scoreFormat ?? 'POINT_10', max = al.scoreMax(f), step = al.scoreStep(f), out = h('output', null, e.score ? num(e.score) : t('mwNoScore'));
      kids.push(part(t('mwState'), h('div', { class: 'mw-chips' }, ...al.AL_STATUSES.map((s) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(e.status === s), 'data-status': s, onclick: () => { edit({ status: s }); draw(); } }, t(STATUS[s]))))),
        part(t('mwScore'), h('div', { class: 'mw-score' }, h('input', { type: 'range', min: 0, max, step, value: e.score ?? 0, 'aria-label': t('mwScore'), oninput: (ev: Event) => { const v = Number((ev.target as HTMLInputElement).value); out.textContent = v ? num(v) : t('mwNoScore'); edit({ score: v }); } }), out)),
        h('div', { class: 'mw-dates' }, ...(['startedAt', 'completedAt'] as const).map((k) => h('label', null, h('span', null, t(k === 'startedAt' ? 'mwStarted' : 'mwFinished')), h('input', { type: 'date', class: 'input', value: dateText(e[k]), onchange: (ev: Event) => edit({ [k]: dateFrom((ev.target as HTMLInputElement).value) }) })))),
        switchRow(t('mwPrivate'), null, !!e.private, (on) => edit({ private: on })));
    } else if (o.work.ids.al) kids.push(rowButton('link', t('mwSignIn'), () => { sh.close(); void import('../anilistLink').then((m) => m.anilistSignIn(() => o.changed())); }, { cls: 'mw-card' }));
    const input = h('input', { type: 'text', class: 'input', maxlength: 60, placeholder: t('mwNewCat'), 'aria-label': t('mwNewCat'), enterkeyhint: 'done' }) as HTMLInputElement; const add = (): void => { const c = addCategory(input.value); input.value = ''; input.blur(); if (c) { setCategories([o.work], [...has, c.id]); o.changed(); draw(); } };
    kids.push(part(t('mwCats'), cats.length ? h('div', { class: 'mw-chips' }, ...cats.map((c) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(has.has(c.id)), onclick: () => { if (has.has(c.id)) has.delete(c.id); else has.add(c.id); setCategories([o.work], [...has]); o.changed(); draw(); } }, h('span', { dir: 'auto' }, c.name)))) : null,
      h('form', { class: 'mw-newcat', onsubmit: (ev: Event) => { ev.preventDefault(); add(); } }, input, iconButton('plus', t('mwNewCat'), add))),
      h('button', { type: 'button', class: 'btn danger mw-wide', onclick: () => { sh.close(); const undo = removeFromLibrary(o.work); o.changed(); offerUndo(t('mwRemoved'), () => { undo(); o.changed(); }); } }, icon('trash'), t('mwRemove')));
    box.replaceChildren(...kids.filter((x): x is Node => !!x));
  };
  draw();
}

/* ---------- the extensions that have it ---------- */
export interface ExtDo { feed: () => Feed; spans: (sourceId: string) => LangSpan[]; use: (id: string, on: boolean) => void; prefer: (id: string, on: boolean) => void; open: (s: FeedSource) => void; again: (id?: string) => void; is: (s: FeedSource, url: string, yes: boolean) => void; drop: (s: FeedSource) => void; done: () => void }
export function extensionSheet(work: Work, title: string, o: ExtDo): { refresh: () => void; close: () => void } {
  const sh = sheet(t('mwExtTitle'), title, { onClose: () => o.done() }); const box = h('div', { class: 'mw-exts' }), head = h('div', { class: 'mw-ext-bar', role: 'status' }); sh.body.append(head, box); let sig = '';
  const act = (label: string, run: () => void, cls = 'tonal'): HTMLElement => h('button', { type: 'button', class: `btn small ${cls}`, onclick: run }, label);
  const refresh = (): void => {
    if (!sh.el.isConnected) return; const f = o.feed(), first = setsOf(work).first ?? []; const s = JSON.stringify([f.asked, f.of, f.sources.map((x) => [x.source.id, x.state, x.off, x.count, x.maybe?.length]), first]); if (s === sig) return; sig = s;
    const row = (x: FeedSource, sub: string | Node, end: Node | null, more = false): HTMLElement => h('div', { class: `mw-ext ${x.off ? 'off' : ''}`, 'data-src': x.source.id }, face(x.source, 'big'), h('span', { class: 'grow mw-two' }, h('span', { class: 'mw-up-name' }, h('b', { dir: 'auto' }, x.source.name), first[0] === x.source.id && !x.off ? h('span', { class: 'mw-badge' }, t('mwPreferred')) : null), h('small', { dir: 'auto' }, sub)),
      more ? iconButton('more', `${t('more')}: ${x.source.name}`, (e?: Event) => menu(x.source.name, [!x.off && { icon: 'pin', label: t('mwPrefer'), on: first[0] === x.source.id, run: () => { o.prefer(x.source.id, first[0] !== x.source.id); refresh(); } }, { icon: 'external', label: t('mwOpenPage'), run: () => o.open(x) }, { icon: 'refresh', label: t('mwAskAgain'), run: () => o.again(x.source.id) }, { icon: 'minus', label: t('mwNotThis'), danger: true, run: () => { o.drop(x); refresh(); } }], e)) : null, end);
    const use = (x: FeedSource): HTMLElement => h('label', { class: 'mw-sw' }, toggle(!x.off, (on) => { o.use(x.source.id, on); refresh(); }, x.source.name));
    const langs = (x: FeedSource): string => { const l = o.spans(x.source.id); return l.length ? l.slice(0, 3).map((y) => `${langName(y.lang)} ${y.first === undefined ? num(y.count) : y.first === y.last ? num(y.first) : `${num(y.first)}–${num(y.last!)}`}`).join(' · ') + (l.length > 3 ? ` +${num(l.length - 3)}` : '') : f.table.parts ? nParts(x.count) : nChapters(x.count); };
    const at = (x: FeedSource): number => { const i = first.indexOf(x.source.id); return i < 0 ? 99 : i; };
    const has = f.sources.filter((x) => x.state === 'ok' && (x.count || x.off)).sort((a, b) => at(a) - at(b)), you = f.sources.filter((x) => x.state === 'check' || x.maybe?.length), bad = f.sources.filter((x) => x.state === 'failed' || x.state === 'resting'), none = f.sources.filter((x) => x.state === 'none' || (x.state === 'ok' && !x.count && !x.off));
    head.replaceChildren(...(f.done ? [] : [h('span', { class: 'spinner tiny' }), h('span', null, t('mwAsking', { a: num(f.asked), n: num(f.of) }))])); head.hidden = f.done;
    const maybe = (x: FeedSource): HTMLElement => h('div', { class: 'mw-maybe' }, row(x, t('mwMaybeSame'), null), ...(x.maybe ?? []).slice(0, 8).map((m) => h('div', { class: 'mw-maybe-one' }, h('span', { class: 'grow', dir: 'auto' }, m.title), act(t('mwYesThis'), () => o.is(x, m.url, true)), iconButton('close', `${t('mwNotThis')}: ${m.title}`, () => o.is(x, m.url, false)))));
    const list = (title: string, kids: HTMLElement[]): HTMLElement | null => (kids.length ? part(title, ...kids) : null);
    const y = sh.body.scrollTop; box.replaceChildren(...[
      list(t('mwGrpYou'), you.map((x) => (x.maybe?.length ? maybe(x) : row(x, t('mwStCheck'), act(t('mwOpenSite'), () => o.open(x)))))),
      list(t('mwGrpUse'), has.map((x) => row(x, x.off ? t('mwStOff') : langs(x), use(x), true))),
      list(t('mwStFailed'), bad.map((x) => row(x, x.state === 'resting' ? t('mwStRests') : x.source.home.replace(/^https?:\/\/(www\.)?|\/.*$/g, ''), act(t('retry'), () => o.again(x.source.id))))),
      none.length ? part(t('mwGrpNone'), h('p', { class: 'mw-dim', dir: 'auto' }, none.map((x) => x.source.name).join(' · '))) : null,
    ].filter((x): x is HTMLElement => !!x)); sh.body.scrollTop = y;
    sh.actions.replaceChildren(h('button', { type: 'button', class: 'btn tonal', disabled: !f.done, onclick: () => o.again() }, icon('refresh'), t('mwAskAgain')));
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
    switchRow(t('mwNames'), null, v.names, (names) => put({ names })), o.groups ? rowButton('user', t('mwGroups'), () => { sh.close(); o.groups!(); }, { end: icon('chevronRight') }) : h('span')); if (had) box.querySelector<HTMLElement>(`[data-v="${had}"]`)?.focus({ preventScroll: true }); };
  draw(); sh.actions.append(h('button', { type: 'button', class: 'btn tonal', onclick: () => { v = plainView(); o.set(v); draw(); } }, t('reset')), h('button', { type: 'button', class: 'btn tonal', onclick: () => { o.asDefault(v); toast(t('mwDefaultDone')); } }, t('mwDefault')));
}
export function groupsSheet(title: string, all: { name: string; langs: string[]; n: number }[], out: ReadonlySet<string>, keyOf: (name: string) => string, set: (name: string, on: boolean) => void): void {
  const sh = sheet(t('mwGroups'), title); sh.body.append(h('p', { class: 'mw-dim' }, t('mwGroupsNote')), h('div', { class: 'mw-lib' }, ...all.map((g) => switchRow(g.name, `${g.langs.map(langName).join(' · ')} · ${nChapters(g.n)}`, !out.has(keyOf(g.name)), (on) => set(g.name, on)))));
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
