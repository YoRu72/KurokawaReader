// What the user does with his library, the same from everywhere (a card's menu, a title's page, a delete sheet): a
// title put in or taken out, its status, its next episode watched, and — when files are deleted — whether the title
// stays. An anime's library follows the AniList list when there is an account (anime/libSync.ts); a film or a series is
// in the library of TV & Movies (tv/library.ts, its watchlist).
import { h, icon, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { offerUndo } from '../ui/undo';
import * as L from '../anime/myLibrary';
import type { AlStatus } from '../anilist';
import type { ColItem } from '../library/collections';
import type { MenuRow } from './libraryUi';

type Item = Pick<ColItem, 'kind' | 'id' | 'type' | 'name' | 'poster' | 'year' | 'rating'>;
const named = (s: string): string => `⁨${s}⁩`;
export const STATUSES: AlStatus[] = ['CURRENT', 'PLANNING', 'COMPLETED', 'PAUSED', 'DROPPED', 'REPEATING'];
export const statusWord = (s: AlStatus): string => t(({ CURRENT: 'statusWatching', PLANNING: 'statusPlanning', COMPLETED: 'statusCompleted', PAUSED: 'statusPaused', DROPPED: 'statusDropped', REPEATING: 'statusRepeating' } as const)[s]);
/** «Watching · 3/24». */
export const whereIn = (e: L.LibEntry): string => [statusWord(e.status), e.progress || e.eps ? `⁦${localDigits(e.progress)}${e.eps ? `/${localDigits(e.eps)}` : ''}⁩` : ''].filter(Boolean).join(' · ');
/** Sent to the account; true when it made an entry there that was not. */
const push = (id: number): Promise<boolean> => import('../anime/libSync').then((m) => m.push(id)).catch(() => false);
const libOf = (it: Item): L.LibTitle => ({ id: Number(it.id), name: it.name, cover: it.poster, ...(Number(it.year) > 1900 ? { year: Number(it.year) } : {}) });

/* ---------- an anime ---------- */
/** Put in the library («planning» until watched). How many episodes it has is learned behind it. */
export function addAnime(it: Item, status: AlStatus = 'PLANNING', quiet = false): Promise<boolean> {
  const id = Number(it.id); if (!(id > 0)) return Promise.resolve(false);
  const known = !!L.entry(id); const e = L.add(libOf(it), status); if (known && e.status !== status) L.change(id, { status });
  const made = push(id); if (!e.eps) void facts(id);
  if (!quiet) offerUndo(t('libAdded', { name: named(it.name) }), () => unAdd(id, made));
  return made;
}
/** An addition undone — on the account's list too, only when it was not there before. */
const unAdd = (id: number, made: Promise<boolean>): void => { void made.then((m) => { L.take(id, m); if (m) void push(id); }); };
const facts = (id: number): Promise<void> => import('../anime/libSync').then((m) => m.learn(id)).catch(() => undefined);
/** On the account's list but not read here yet: its entry brought in first. */
async function readAccount(it: Item): Promise<void> {
  const id = Number(it.id); if (L.entry(id)) return; const al = await import('../anilist'); if (!al.linked()) return;
  const a = await al.media(id).catch(() => null); if (a?.entry && !L.entry(id)) L.noteRemote({ ...libOf(it), eps: a.episodes ?? undefined, status: a.entry.status, progress: a.entry.progress, score: a.entry.score, at: Date.now() });
}
/** Taken out: one on the account's list too is asked about — from here only, or from there as well. */
export async function removeAnime(it: Item): Promise<void> {
  const id = Number(it.id); const al = await import('../anilist');
  await readAccount(it);
  const e = L.entry(id); if (!e) return;
  const go = (account: boolean): void => {
    const was = L.take(id, account); if (!was) return; if (account) L.held.add(id);
    // (Held until the Undo is over: what is deleted from the account's list cannot be brought back as it was.)
    offerUndo(account ? t('libRemovedBoth', { name: named(it.name) }) : t('libRemoved', { name: named(it.name) }), () => { L.held.delete(id); L.restore(was); }, undefined, account ? { commit: () => { L.held.delete(id); void push(id); } } : undefined);
  };
  if (!al.linked() || !e.base) { go(false); return; }
  const sh = openSheet(t('libRemoveFrom'), t('close')); sh.el.classList.add('lib-menu', 'p12-solid', 'lib-remove');
  const row = (ic: string, label: string, hint: string, account: boolean) => h('button', { type: 'button', class: 'dest-row' + (account ? ' danger' : ''), dataset: { act: account ? 'account' : 'here' }, onclick: () => { sh.close(); go(account); } }, icon(ic), h('span', { class: 'grow' }, label, h('small', { class: 'src' }, hint)));
  sh.body.append(h('p', { class: 'hint', dir: 'auto' }, it.name), h('div', { class: 'dest-list' }, row('library', t('libRemoveHere'), t('libRemoveHereHint'), false), row('trash', t('libRemoveBoth'), t('libRemoveBothHint'), true)));
}
/** The status, chosen from a list (not in the library yet: put in with it). */
export function statusSheet(it: Item): void {
  const id = Number(it.id); const cur = L.entry(id)?.status; const sh = openSheet(t('animeStatus'), t('close')); sh.el.classList.add('lib-menu', 'p12-solid', 'lib-status');
  const set = async (s: AlStatus): Promise<void> => {
    sh.close(); await readAccount(it); const was = L.entry(id); if (was?.status === s) return;
    const made = was ? null : addAnime(it, s, true); if (was) { L.change(id, { status: s }); void push(id); }
    offerUndo(t('libStatusSet', { name: named(it.name), s: statusWord(s) }), () => { if (made) { unAdd(id, made); return; } L.change(id, { status: was!.status, progress: was!.progress }); void push(id); });
  };
  sh.body.append(h('p', { class: 'hint', dir: 'auto' }, it.name), h('div', { class: 'dest-list', role: 'radiogroup', 'aria-label': t('animeStatus') }, ...STATUSES.map((s) => h('button', { type: 'button', class: 'dest-row' + (cur === s ? ' on' : ''), role: 'radio', 'aria-checked': String(cur === s), dataset: { status: s }, onclick: () => void set(s) }, icon(cur === s ? 'check' : s === 'CURRENT' ? 'play' : s === 'PLANNING' ? 'bookmark' : s === 'COMPLETED' ? 'eye' : s === 'PAUSED' ? 'pause' : s === 'DROPPED' ? 'close' : 'repeat'), h('span', { class: 'grow' }, statusWord(s))))));
}

/* ---------- both ---------- */
/** The library's rows of a card's menu: the next episode (or the film) watched, in or out of the library, the status. */
export async function libraryRows(item: Item): Promise<{ watch: MenuRow; rows: MenuRow[] }> {
  const play = (episode?: number): void => { void import('../library/queuePlay').then((P) => P.playItem({ ...P.itemFor(item, episode ? { episode } : undefined), id: '', added: Date.now() })); };
  if (item.kind === 'anime') {
    const id = Number(item.id); const e = L.entry(id); const next = e && !(e.eps && e.progress >= e.eps) ? e.progress + 1 : 0;
    return { watch: { group: 'go', icon: 'play', label: next && e!.format !== 'MOVIE' ? t('libWatchEp', { n: localDigits(next) }) : t('epWatchNow'), /* (all of it watched: from the first again) */ run: () => play(e && !next ? 1 : undefined) }, rows: [
      e ? { group: 'keep', icon: 'check', label: t('libRemoveFrom'), run: () => void removeAnime(item) } : { group: 'keep', icon: 'library', label: t('libAddTo'), run: () => addAnime(item) },
      { group: 'keep', icon: 'tag', label: e ? t('libStatusNow', { s: whereIn(e) }) : t('animeStatus'), run: () => statusSheet(item) }] };
  }
  const lib = await import('../tv/library'); const on = lib.inWatchlist(item.id); const m = { id: item.id, type: item.type ?? 'series' as const, name: item.name, poster: item.poster, year: item.year, imdbRating: item.rating, genres: [] };
  const flip = (): void => { lib.toggleWatchlist(m); window.dispatchEvent(new Event('kt:remount')); };
  return { watch: { group: 'go', icon: 'play', label: t('epWatchNow'), run: () => play() }, rows: [{ group: 'keep', icon: on ? 'check' : 'library', label: on ? t('libRemoveFrom') : t('libAddTo'), run: () => { flip(); offerUndo(t(on ? 'libRemoved' : 'libAdded', { name: named(item.name) }), flip); } }] };
}

/** Files about to be deleted: a switch that says what happens to their titles — kept in the library, status and
 *  progress with them, or taken out of it too —, set as they are now. `done`: applied once the files are gone. */
export interface KeepPart { el: HTMLElement; done: () => void }
export async function keepPart(items: Item[]): Promise<KeepPart | null> {
  const its = [...new Map(items.filter((x) => x.id && (x.kind !== 'anime' || Number(x.id) > 0)).map((x) => [`${x.kind}:${x.id}`, x])).values()]; if (!its.length) return null;
  const lib = its.some((x) => x.kind === 'tv') ? await import('../tv/library') : null;
  // (An anime with files here is in the library, unless the user took it out: so it stays when they go.)
  L.noteFiles(its.filter((x) => x.kind === 'anime').map(libOf));
  const has = (x: Item): boolean => (x.kind === 'anime' ? L.inLibrary(Number(x.id)) : lib!.inWatchlist(x.id));
  const was = its.filter(has); const one = its.length === 1; const e = one && its[0].kind === 'anime' ? L.entry(Number(its[0].id)) : undefined;
  const hint = h('small', { class: 'src' });
  const box = h('input', { type: 'checkbox', role: 'switch', class: 'lib-keep-box', checked: !!was.length, onchange: () => say() }) as HTMLInputElement;
  const say = (): void => { hint.textContent = box.checked ? (e?.progress ? t('libKeepHintAt', { p: whereIn(e) }) : t('libKeepHint')) : !was.length ? t('libKeepNot') : was.some((x) => x.kind === 'anime' && L.entry(Number(x.id))?.base) ? t('libKeepOffAl') : t('libKeepOff'); }; say();
  return { el: h('label', { class: 'row switch-row lib-keep' }, h('span', null, t(one ? 'libKeep' : 'libKeepN'), hint), box), done: () => {
    // (Changed neither way: nothing is touched. Off: the ones that were in; on: put in only where none was.)
    if (box.checked === !!was.length) return;
    for (const x of box.checked ? its : was) {
      if (x.kind === 'anime') { if (box.checked) void addAnime(x, 'PLANNING', true); else L.take(Number(x.id), false); }
      else if (box.checked !== lib!.inWatchlist(x.id)) lib!.toggleWatchlist({ id: x.id, type: x.type ?? 'series', name: x.name, poster: x.poster, year: x.year, genres: [] });
    }
  } };
}
/** The title a download belongs to, as the library knows it (none: an ordinary download). */
export function titleOfTask(m: { anilistId?: number; imdbId?: string; title?: string; season?: number; episode?: number; cover?: string } | undefined, fallback: string): Item[] {
  if (!m) return []; const name = (m.title ?? fallback).replace(/\s·\s[^·]*$/, '');
  if (m.anilistId) return [{ kind: 'anime', id: String(m.anilistId), name: L.entry(m.anilistId)?.name || name, poster: m.cover }];
  return m.imdbId ? [{ kind: 'tv', id: m.imdbId, type: m.episode !== undefined ? 'series' : 'movie', name, poster: m.cover }] : [];
}
