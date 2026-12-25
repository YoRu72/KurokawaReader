// The one door for everything the app tells: whoever has news (new chapters, new episodes, downloads, lists, the app's own
// version) calls `tell`, whoever learns that it is old calls `gone`. Where it goes is rules.ts's, what was told book.ts's,
// how it leaves the page out.ts's. Loaded a moment after the first screen; the buttons' work (acts.ts) when one is pressed.
import { dateLocale, getLang, loadRest, localDigits, onLangChange, t } from '../i18n';
import { activeId } from '../library/profiles';
import { navigate, onRoute, routerInternals } from '../router';
import { getSettings, onSettingsChange, updateSettings } from '../settings';
import { toast } from '../ui/dom';
import { Book, type Rec } from './book';
import { out, type Access, type Sent, type Tap } from './out';
import { cleanPrefs, idOf, type ActId, type Item, type Kind, type Note, type NotePrefs } from './rules';
import { Teller } from './teller';
import { iso, labelOf, NAME, sumOf, textOf } from './words';

export type { Act, ActId, Item, Kind, Note, NotePrefs } from './rules';

/* ---------- the choices ---------- */
const PREFS = 'kt.notify';
/** (Finished and failed downloads have had their switch in the settings for long: that one is asked, and set.) */
export function notePrefs(): NotePrefs {
  let x: unknown = null; try { x = JSON.parse(localStorage.getItem(PREFS) ?? 'null'); } catch { /* as at first */ } const p = cleanPrefs(x), s = getSettings();
  return { ...p, off: [...p.off.filter((k) => k !== 'done' && k !== 'failed'), ...(s.notifyDone === false ? ['done' as const] : []), ...(s.notifyFailed === false ? ['failed' as const] : [])] };
}
export function setNotePrefs(patch: Partial<NotePrefs>): void {
  const p = { ...notePrefs(), ...patch }; try { localStorage.setItem(PREFS, JSON.stringify(p)); } catch { /* full */ }
  const s = getSettings(), done = !p.off.includes('done'), failed = !p.off.includes('failed'); if (patch.off && ((s.notifyDone !== false) !== done || (s.notifyFailed !== false) !== failed)) updateSettings({ notifyDone: done, notifyFailed: failed });
  send(); void teller().restyle(); for (const f of subs) f();
}
const subs = new Set<() => void>(); export const onNotePrefs = (f: () => void): (() => void) => { subs.add(f); return () => { subs.delete(f); }; };

/* ---------- where the person is ---------- */
const phone = (): boolean => out().name === 'android';
const player = (): boolean => !!document.querySelector('.kt-player');
/** (A computer: a film over the whole screen is being watched also when the other screen has the keyboard.) */
const film = (): boolean => !document.hidden && player() && (!!document.fullscreenElement || (innerWidth >= screen.width && innerHeight >= screen.height));
const front = (): boolean => !document.hidden && (phone() || document.hasFocus() || film());
const here = async (): Promise<{ front: boolean; busy: boolean; access: boolean; sound: boolean }> => { const f = front(); return { front: f, busy: player() || !!document.querySelector('.mr-root'), access: (await access()).granted, sound: player() }; };
const path = (): string => location.hash.replace(/^#/, '').replace(/\?.*$/, '') || '/';
const looking = (n: Note): boolean => path() === n.open || (n.kind === 'chapters' && /^\/manga\/(library|updates)$/.test(path())) || (n.kind === 'videos' && location.hash.includes('tab=followed') && n.open.includes('tab=followed'));

let acc: { at: number; is: Promise<Access> } | null = null;
/** Whether the system lets the app notify; `ask`: its question put first (only where the person has just switched something on). */
export function access(ask = false): Promise<Access> { if (!ask && acc && Date.now() - acc.at < 5000) return acc.is; acc = { at: Date.now(), is: out().access(ask) }; return acc.is; }
export const openSystem = (kind?: Kind): Promise<void> => out().settings?.(kind) ?? Promise.resolve();
const SAID = 'kt.tmp.noteRefused';
/** A kind (or an alert, a check that tells) was switched on: the permission is asked for now, and never before. Refused:
 *  said once, with the way to the phone's settings; afterwards the row in Settings → Notifications says it. */
export async function wantAccess(): Promise<boolean> {
  const a = await access(true); if (a.granted) { try { localStorage.removeItem(SAID); } catch { /* private mode */ } return true; }
  let said = false; try { said = localStorage.getItem(SAID) === '1'; localStorage.setItem(SAID, '1'); } catch { /* private mode */ }
  if (!said) toast(t('ntRefused'), 'info', 9000, a.settings ? { label: t('ntToSettings'), run: () => void openSystem() } : undefined); return false;
}

/* ---------- a message in the app ---------- */
const FIRST: Partial<Record<Kind, ActId>> = { failed: 'again', lists: 'signin' };
function message(recs: Rec[], act: (a: ActId) => void): void {
  const n = recs[0].n, kind = n.kind; if (kind === 'done' || kind === 'app') return;   // (Their own card is there.)
  const words = recs.length === 1 ? `${iso(n.title)} · ${textOf(n)}` : sumOf(kind, '', recs, { hide: false }, 0).text; const a = recs.length === 1 ? n.acts?.find((x) => x.id === FIRST[kind])?.id ?? 'open' : 'open';
  toast(words, kind === 'failed' ? 'error' : 'info', 7000, kind === 'test' ? undefined : { label: labelOf(a), run: () => act(a) });
}

/** To the page a notice leads to. Back from it goes where it always goes; when the notice opened the app, to the page
 *  above it (new chapters for a manga), not out of the app. */
const UNDER: [RegExp, string][] = [[/^\/manga\/work\//, '/manga/updates'], [/^\/manga\/./, '/manga'], [/^\/anime\/./, '/anime'], [/^\/tv\/./, '/tv'], [/^\/settings\/./, '/settings']];
export function openPage(p: string): void { const under = routerInternals.stack.length < 2 ? UNDER.find(([r]) => r.test(p))?.[1] : undefined; if (under && path() !== p) navigate(under, true); if (path() !== p) navigate(p); }

/* ---------- the one that tells ---------- */
let one: Teller | null = null;
export function teller(): Teller {
  return (one ??= new Teller(new Book(), {
    now: () => Date.now(), profile: activeId, prefs: notePrefs, here, looking, page: message, open: (p) => (p === '#recent' ? void import('../views/noticesList').then((m) => m.noticesList()).catch(() => undefined) : openPage(p)),
    system: (b) => out().show(b).catch((e) => console.warn('notice', e)), away: (ids) => out().gone(ids).catch(() => undefined), ...(out().later ? { later: (l) => out().later!(l) } : {}),
    act: async (a, n) => (await import('./acts')).act(a, n), timer: (f, ms) => window.setTimeout(f, ms), untimer: (i) => window.clearTimeout(i),
  }));
}
/** (What the phone found by itself is taken over first: the page's own check finds the same.) */
export const tell = (n: Note | readonly Note[]): Promise<void> => Promise.all([loadRest(), phone() ? import('./look').then((m) => m.found()) : null]).catch(() => undefined).then(() => teller().tell(n));
export const gone = (kind: Kind, key?: string, items?: ReadonlySet<string>): Promise<void> => teller().gone(kind, key, items);
/** What is told of a kind and not looked at yet. */
export const unseen = (kind?: Kind): Rec[] => teller().book.of(activeId()).filter((r) => r.st !== 'seen' && (!kind || r.n.kind === kind));
export const told = (): Rec[] => teller().book.of(activeId()).filter((r) => r.n.kind !== 'test' && !r.x && !(r.st === 'due' && !r.until));
/** Not looked at yet, of those in the list. */
export const fresh = (): Rec[] => told().filter((r) => r.st === 'shown');
export const clear = (ids: readonly string[]): Promise<Rec[]> => teller().clear(ids), restore = (was: readonly Rec[]): Promise<void> => teller().restore(was);
export const textFor = (r: Rec): string => textOf(r.n);
export const onTold = (f: () => void): (() => void) => teller().book.on(f);
/** The list behind the bell was looked at: what stands in it needs no notice any more. */
export const looked = (): Promise<void> => teller().looked();
export const press = (id: string, a: ActId, at?: number): Promise<void> => teller().press(id, a, at);
export const sendTest = async (): Promise<boolean> => { const ok = await wantAccess(); await tell({ kind: 'test', key: 'test', title: t('alertTestTitle'), text: t('alertTestBody'), open: '/settings/notifications' }); return ok; };

/** A download of the person's ended. (While the app is not in front the phone's service and the computer's shell say it
 *  themselves; in front a finished one has its card already. Stream-made and prefetched ones never come here.) */
export async function download(x: { id: string; name: string; ok: boolean; why?: string }): Promise<void> {
  if (front() ? x.ok : out().downloads) return;
  await tell({ kind: x.ok ? 'done' : 'failed', key: x.id, title: x.ok ? t('ntDoneOne') : t('ntFailOne'), text: x.why ? `${iso(x.name)} · ${x.why}` : iso(x.name), open: x.ok ? `/task/${x.id}` : '/', acts: x.ok ? [{ id: 'folder', arg: x.id }] : [{ id: 'again', arg: x.id }] });
}

/** Chapters of the manga queue ended, a queue at a time (manga/jobNotes.ts). (On a phone its own side says it while the
 *  app is not in front; a finished one is in sight here already.) */
export const MANGA_DOWNLOADS = '/manga/downloads';
export async function chaptersEnded(x: { ok: boolean; title: string; text: string }): Promise<void> {
  if (front() ? x.ok : phone()) return; const kind = x.ok ? 'done' : 'failed';
  await tell({ kind, key: 'manga:chapters', title: x.title, text: x.text, open: MANGA_DOWNLOADS, ...(x.ok ? {} : { acts: [{ id: 'again' as const }] }) });
}
/** Sites that must see the person before the chapters asked for can come: one notice for all of them, told again only when
 *  another one joins; with none left it goes. */
export async function sitesWait(sources: readonly string[]): Promise<void> {
  if (!sources.length) { if (teller().book.of(activeId()).some((r) => r.n.kind === 'site')) await teller().forget((r) => r.n.kind === 'site' && r.p === activeId()); if (phone()) await out().gone(['site.manga']); return; }
  if (!front() && phone()) return; await tell({ kind: 'site', key: 'manga', title: t('ntSites'), open: MANGA_DOWNLOADS, items: sources.map((k) => ({ k })) });
}

/** A file made by the app (a clip cut out of a video) is ready, or was not made. (In front its own card says so.) */
export async function fileDone(x: { path: string; title: string; text: string; ok: boolean }): Promise<void> {
  if (!front()) await tell({ kind: x.ok ? 'done' : 'failed', key: `file:${x.path}`, title: x.title, text: x.text, open: '/', ...(x.ok ? { acts: [{ id: 'folder' }] } : {}) });
}
/** A new version of the app: told outside it once, however often the check finds it again. */
export async function appNews(version: string, ready: boolean): Promise<void> {
  if (front() || teller().book.get(idOf('app', activeId(), version))) return; await teller().gone('app');
  await tell({ kind: 'app', key: version, title: t('appName'), text: t(ready ? 'ntAppNew' : 'ntAppFound', { v: version }), open: '/settings/updates', acts: [{ id: 'install' }, { id: 'later' }] });
}

/* ---------- its beginning ---------- */
/** The channels' names, the buttons' words and the choices, for the side that tells while no page runs. */
function send(): void {
  const o = out(); if (!o.send) return; void loadRest().catch(() => undefined).then(() => {
    const p = notePrefs(), name = (k: Kind): string => t(NAME[k]);
    const s: Sent = { names: { chapters: name('chapters'), episodes: name('episodes'), videos: name('videos'), done: name('done'), failed: name('failed'), site: name('site'), lists: name('lists'), app: name('app'), test: name('app'), running: t('ntRunning') }, groups: { library: t('ntGroupLibrary'), downloads: t('ntGroupDownloads'), app: t('ntGroupApp') },
      // (With their places left open: the numbers are put in there.)
      words: { looking: t('ckLooking'), stop: t('mgdStop'), percent: (0).toLocaleString(dateLocale(), { style: 'percent' }).replace(/\p{Nd}/u, '{n}'), doneOne: t('ntDoneOne'), doneN: t('ntDoneN', { n: '{n}' }), failOne: t('ntFailOne'), failN: t('ntFailN', { n: '{n}' }), open: labelOf('open'), folder: labelOf('folder'), again: labelOf('again'), later: labelOf('later'), read: labelOf('read'), markRead: labelOf('markRead'), play: labelOf('play'), download: labelOf('download'), chapter: t('mgdChapter', { n: '{n}' }), chapters: t('mgdChapters', { n: '{n}' }), episode: t('alertNewOne', { ep: '{ep}' }), episodes: t('alertNewMany', { n: '{n}', ep: '{ep}' }), new1: t('mlNewCh1'), newN: t('mlNewChN', { n: '{n}' }), hidden: t('ntHiddenNew', { n: '{n}' }), sum: t('ntSum', { c: '{c}', m: '{m}' }), sumEp: t('ntSumEp', { c: '{c}', m: '{m}' }), app: t('ntAppFound', { v: '{v}' }), chaptersDone: t('ntChDoneN', { n: '{n}' }), chaptersFailed: t('ntChFailN', { n: '{n}' }), site: t('ntSiteText'), more: t('ntMore', { n: '{n}' }), comma: getLang() === 'ar' ? '، ' : ', ', digits: localDigits('0123456789'), videos: t('ntVideosN', { n: '{n}' }) },
      lock: p.lock, hide: p.hide, off: p.off, quiet: p.quiet, digest: p.digest, rtl: document.documentElement.dir === 'rtl', tz: -new Date().getTimezoneOffset() };
    return o.send!(s);
  }).catch(() => undefined);
}
const pressed = (l: Tap[]): void => { for (const x of l) void (x.id.startsWith('task.') ? import('./acts').then((m) => m.onTask(x.id.slice(5), x.act)) : press(x.id, x.act, x.at)).catch((e) => console.warn('notice', e)); };

/** (Changes of the lists that went out after all, by another way than the clock's.) */
const old = (): void => { if (unseen('lists').length) void import('../check/lists').then((m) => { if (!m.unsent()) void gone('lists'); }).catch(() => undefined); };

let begun = false;
export function startNotify(): void {
  if (begun) return; begun = true; const o = out(), me = activeId(), T = teller();
  // (A computer had a switch of its own for finished downloads: what it said is kept.)
  const pw = getSettings().power; if (pw && pw.notifyDone !== undefined) { const { notifyDone, ...rest } = pw; updateSettings({ power: rest, ...(notifyDone ? {} : { notifyDone: false }) }); }
  onRoute(() => { void T.visited(path()); if (o.downloads && path() === '/') void o.gone(['task.*']); if (phone() && path() === MANGA_DOWNLOADS) void o.gone(['task.manga-done', 'task.manga-failed', 'site.manga']); }); const found = (): Promise<void> => (phone() ? import('./look').then((m) => m.found()).catch((e) => console.warn('notices', e)) : Promise.resolve());
  o.onTap((l) => void found().then(() => pressed(l)), (ids) => void T.swiped(ids)); if (phone()) void import('./look').then((m) => m.startLook()).catch(() => undefined); send(); onLangChange(send);
  // (Those of the person before are not for this one's eyes: their buttons would do nothing here either.)
  const others = T.book.drop((r) => r.p !== me && (r.sys === 1 || r.st === 'due')).filter((r) => r.sys).map((r) => r.id);
  void (async () => { if (others.length) await o.gone([...others, ...['chapters.sum', 'episodes.sum']]); await found(); const r = await o.take(); if (r.shown.length) T.shownAway(r.shown); if (r.away.length) await T.swiped(r.away); await loadRest().catch(() => undefined); pressed(r.taps.filter((x) => !(x.act === 'later' && r.shown.includes(x.id)))); await T.flush(); })().catch((e) => console.warn('notices', e));
  let adult = !!getSettings().animeAdult; onSettingsChange(() => { const now = !!getSettings().animeAdult; if (adult && !now) void T.forget((x) => !!x.n.adult && x.n.kind === 'episodes'); adult = now; });
  void import('../views/noticesBadge').then((m) => m.noticesBadge()).catch(() => undefined);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { acc = null; void found().then(() => T.flush()); old(); } });
  // (Chapters told: watched, so that a read one leaves its notice, and one of a work hidden since leaves the list.)
  if (T.book.of(me).some((r) => r.n.kind === 'chapters')) void import('../views/manga/updateNotice').then((m) => m.followRead()).catch(() => undefined);
}
export type { Rec } from './book';
