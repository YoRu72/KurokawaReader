// Online fonts: the last step of the font resolver (fontResolve.ts) — after the video's own fonts, those beside it, the
// user's folder, the app's stored fonts and the computer's. For each family a subtitle asks for that the device does
// not have, the enabled sources are asked in their order (queue.ts paces them), the first verified file is kept
// (store.ts) and the player is told once through the existing «fonts ready → rebuilt once» path (the `kt-fonts-ready`
// event subtitles.ts already handles; the subtitle track is never switched off). Never awaited by playback. Each
// family's state is told to subscribers (a function list — no window or document listener is added here). Loaded
// lazily, with the player; never from a start module.
import { covers, fetchFrom, fileKind, forLibass, hasLatin, isVariable, probe, verifyDownload, type FetchOutcome, type FetchResult, type Net, type ProbeResult } from './fetcher';
import { makeQueue, realClock, localKeep, type Clock, type Keep, type Queue } from './queue';
import { makeStore, type Store } from './store';
import { arabicRuns, drawsText, isBlocked, normFamily, missingFor, subsetsFor, subsetsOfFamily, weightOf } from './normalise';
import { makeStats, type Stats, type SrcStat } from './stats';
import { aliasesOf } from './aliases';
import { askNames, letterWeight, STRONG } from './match';
import { steady } from './steady';
import { normName } from '../fontResolve';
import { bundledTwinOf, twinOf } from './twins';
import { SOURCES } from './sources';
import type { Script, SourceDef } from './source';
import type { CaughtFile, PageView } from './appNet';
import { choiceFor, dropLike, isChosen, likeFor, refusalsOf, refuse, refuserOf, setLike, unrefuse, type FontChoice } from './choices';
import type { LikeCtx, LikeDeps, LikeOffer } from './like';
import { makeLists, newMemo, remember, samePage, type Lists, type ListStore, type Memo } from './lists';

export type FontState = 'searching' | 'saved' | 'present' | 'replaced' | 'notFound' | 'needsUser' | 'wrongFont' | 'tooBig' | 'offline' | 'unsupported' | 'failed';
/** `twin`: the font drawn for it ('replaced'); `by`: whose doing that is — the user's choice (choices.ts), a look-alike
 *  the app took (like.ts); none: the usual face of its lines. */
/** `progress` (while searching): the sources answered so far of those planned for it. */
export interface FamilyState { family: string; state: FontState; source?: string; host?: string; twin?: string; by?: 'choice' | 'like'; arabicIn?: string; tried: { source: string; result: FetchResult | 'paused' | 'resting' }[]; progress?: { done: number; total: number }; /** A font file on its way: how much of it is here (a percentage, once known). */ loading?: { percent?: number } }
export interface OnlinePrefs { enabled: boolean; sources: { id: string; on: boolean }[]; wifiOnly: boolean; twins: boolean; /** Each font fetched kept on the device too (a phone: saved into the fonts folder; Windows: installed for the user); off: only cached while watched. */ keep: boolean }

interface Deps {
  net: () => Promise<Net>; clock: Clock; keep: Keep; store: Store; sources: SourceDef[];
  prefs: () => OnlinePrefs; onReady: () => void; online: () => boolean; metered: () => boolean; isPhone: () => boolean;
  familyNames: (b: Uint8Array) => string[]; capBytes: () => Promise<number>;
  /** Another origin per source id (a test's stub server). */
  origins: Record<string, string>;
  /** The app's own page view (a source's check page shown to the user). */
  pageView: () => Promise<PageView>;
  /** The player told to draw `twin` for `family` only; null where the player has no such per-family path (then no
   *  stand-in is used, nothing is fetched for it, and the row says the original is not freely available). */
  standIn: ((family: string, twin: string) => void) | null;
  /** A short wait between looks at the computer's check window (a test's shorter one). */
  tick: (ms: number) => Promise<void>;
  /** The face the player draws a missing family's lines in, by their script (the user's subtitle font when it has the
   *  letters, else Bahij Nassim when here, else Uthman; Inter for other scripts), as the user reads its name. */
  scriptFace: (arabic: boolean) => Promise<string>;
  /** That Arabic face's bytes (a fetched Latin-only family gets a copy of it under its own name for its Arabic letters). */
  arabicBytes: () => Promise<Uint8Array | null>;
  /** The families a subtitle names that the device does not have (installed, in the video, beside it, in the app):
   *  only those are ever asked of a source. */
  missing: (ass: string) => Promise<string[]>;
  /** The look-alike drawn for a family found nowhere (like.ts); null: none is ever taken. */
  like: ((family: string, c: LikeCtx, d: LikeDeps) => Promise<{ family: string; fresh: boolean } | null>) | null;
  /** Fonts just fetched (their stored ids) kept on the device — keepNative.ts —, with «keep» on. */
  keepOut: (ids: string[]) => Promise<void>;
  /** Sources asked at once for one family at most; a next one starts when one has answered, or when the last started has
   *  not answered within `hedgeMs` (a slow source never holds the others up). */
  concurrency: number; hedgeMs: number;
  /** Sources asked at once from the start, where no list says who has the font (one, where a list does; `concurrency`,
   *  where the lists say the open catalogues lack it: it is a rare one, and most answers will be «no»). */
  width: number;
  /** Where the sources' lists are kept (lists.ts; a test's own). */
  listStore?: ListStore;
  /** One family's search ends after this long (no new source started); what was not asked is asked next time. */
  budgetMs: number;
}

/** The settings with their defaults: on; every source on, in the built-in order; Wi-Fi only off; similar open fonts
 *  used for faces found on no source. */
export async function onlinePrefs(): Promise<OnlinePrefs> {
  const { getSettings } = await import('../../settings'); const o = getSettings().onlineFonts ?? {};
  return { enabled: o.enabled !== false, sources: o.sources ?? [], wifiOnly: o.wifiOnly === true, twins: o.twins !== false, keep: o.keep === true };
}
let prefsNow: OnlinePrefs = { enabled: true, sources: [], wifiOnly: false, twins: true, keep: false };
/** The user's order with every source defined: one he has never seen (added after he saved his list) goes in at its
 *  built-in place — after the last of his that comes before it there (first if none) — on; never appended after his. */
export function sourceOrder(saved: { id: string; on?: boolean }[], all: SourceDef[]): { id: string; on: boolean }[] {
  const ids = all.map((d) => d.id); const out: { id: string; on: boolean }[] = []; const seen = new Set<string>();
  for (const s of saved) if (ids.includes(s.id) && !seen.has(s.id)) { seen.add(s.id); out.push({ id: s.id, on: s.on !== false }); }
  ids.forEach((id, i) => { if (seen.has(id)) return; seen.add(id); let at = 0; out.forEach((x, j) => { if (ids.indexOf(x.id) < i) at = j + 1; }); out.splice(at, 0, { id, on: true }); });
  return out;
}
/** The sources to ask, in the user's order (sourceOrder); those he turned off left out. A source whose files are split
 *  per script is asked after every other: a whole file is taken first wherever one exists. */
export function orderedSources(p: Pick<OnlinePrefs, 'sources'>, all: SourceDef[]): SourceDef[] {
  const byId = new Map(all.map((s) => [s.id, s]));
  const out = sourceOrder(p.sources, all).filter((s) => s.on).map((s) => byId.get(s.id)!);
  const split = (d: SourceDef) => d.kind === 'catalogue' && d.split === true;
  return [...out.filter((d) => !split(d)), ...out.filter(split)];
}

const defaults = (): Deps => ({
  net: async () => (await import('./appNet')).appNet(),
  clock: realClock, keep: localKeep, store: makeStore(), sources: SOURCES,
  prefs: () => prefsNow,
  onReady: () => { window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); },
  online: () => typeof navigator === 'undefined' || navigator.onLine !== false,
  metered: () => { const c = (navigator as unknown as { connection?: { saveData?: boolean; metered?: boolean; type?: string } }).connection; return !!(c && (c.saveData || c.metered || c.type === 'cellular')); },
  isPhone: () => !!(window as unknown as { Capacitor?: { isNativePlatform?(): boolean } }).Capacitor?.isNativePlatform?.(),
  familyNames: () => [], capBytes: async () => (await import('../fontDir')).capMb() * (1 << 20),
  origins: {},
  pageView: async () => (await import('./appNet')).appPageView(),
  // (What is drawn in a missing family's place comes through the resolver, by its look-alike — like.ts —; this older
  // hook is a test's.)
  standIn: null,
  tick: (ms) => new Promise((r) => setTimeout(r, ms)),
  scriptFace: async (arabic) => { const [SB, R] = await Promise.all([import('../subFallback'), import('../fontResolve')]); return R.fontLabel((await SB.fallbackFor(arabic ? AR_SAMPLE : 'Hello')).family); },
  arabicBytes: async () => (await (await import('../subFallback')).fallbackFile(AR_SAMPLE)).bytes,
  missing: missingFor,
  like: async (family, c, x) => (await import('./like')).takeLike(family, c, x),
  keepOut: async (ids) => {
    const K = await import('./keepNative'); const mode = K.keepMode(); if (!mode) return;
    const list = (await D().store.list()).filter((x) => ids.includes(x.id)); if (!list.length) return;
    if (mode === 'phone') await K.saveToFolder(list); else await K.installFonts(list);
  },
  concurrency: 6, hedgeMs: 1500, width: 3, budgetMs: 120_000,
});
const AR_SAMPLE = 'مرحبا بكم في هذه الحلقة';
let deps: Deps | null = null; let queue: Queue | null = null; let namesReady: Promise<void> | null = null; let stats: Stats | null = null;
const D = (): Deps => (deps ??= defaults());
/** The settings read again (the screens call it after a change: a switch turned off stops the next request). */
export async function prefsChanged(): Promise<void> { prefsNow = await onlinePrefs(); }
/** The sources defined, in their built-in order (the settings list them). */
export const sourceDefs = (): SourceDef[] => D().sources;
const Q = (): Queue => (queue ??= makeQueue(D().clock, D().keep));
const S = (): Stats => (stats ??= makeStats(D().clock, D().keep));
let lists: Lists | null = null; let memo: Memo = newMemo();
const L = (): Lists => (lists ??= makeLists({ defs: () => D().sources, origins: () => D().origins, clock: D().clock, store: D().listStore }));
/** The network every ask goes through: each host's turn (queue.ts), and nothing asked twice (lists.ts). */
const line = async (): Promise<(fresh?: boolean) => Net> => remember(Q().gate(await D().net()), D().clock, L(), memo);
/** What the search page and the trying of a font share with the engine (search.ts, tryout.ts). */
export const engine = async () => { await setUp(); await L().load(); return { d: D(), q: Q(), stats: S(), lists: L(), line: await line(), allowed: (): boolean => D().online() && !(D().prefs().wifiOnly && D().isPhone() && D().metered()) }; };
/** The sources' lists kept here, with their dates; and fetched again now (`all`), or those old or missing. */
export async function keptLists(): Promise<ReturnType<Lists['kept']>> { await L().load(); return L().kept(); }
export async function renewLists(o: { all?: boolean } = {}): Promise<number> {
  const d = D(); await setUp(); if (!d.prefs().enabled || !d.online() || d.metered()) return 0;
  const on = new Set(orderedSources(d.prefs(), d.sources).map((x) => x.id)); const host = (x: SourceDef): string => { try { return new URL(d.origins[x.id] ?? x.origin).host.toLowerCase(); } catch { return ''; } };
  return L().renew(Q().gate(await d.net()), { all: o.all, go: () => d.online() && !d.metered() && (o.all === true || asking === 0), use: (x) => on.has(x.id) && !S().resting(x.id) && !Q().paused(host(x)) });
}
/** The lists looked at once in a while, a moment after the last font was asked for (never beside one). */
let renewAt = 0; let renewing: ReturnType<typeof setTimeout> | null = null; const RENEW_LOOK = 6 * 3600_000; const RENEW_WAIT = 15_000;
function renewSoon(): void {
  if (renewing || Date.now() - renewAt < RENEW_LOOK) return;
  renewing = setTimeout(() => { renewing = null; if (asking) return renewSoon(); renewAt = Date.now(); void renewLists().catch(() => 0); }, RENEW_WAIT); (renewing as unknown as { unref?(): void }).unref?.();
}
/** (Tests) Parts handed in; the queue made again with them. */
export function _configure(d: Partial<Deps>): void { deps = { ...D(), ...d }; queue = null; stats = null; lists = null; memo = newMemo(); if (renewing) clearTimeout(renewing); renewing = null; states.clear(); toldPresent.clear(); nested.clear(); seeking.clear(); given.clear(); owed = false; readyAt = 0; if (readyTimer) clearTimeout(readyTimer); readyTimer = null; namesReady = Promise.resolve(); }
/** What each source has done (the settings show it). */
export const sourceStats = (): Record<string, SrcStat> => S().all();
/** A source resting after repeated failures (until its rest ends, a success or the user's test). */
export const sourceResting = (id: string): boolean => S().resting(id);
/**
 * The settings' «Test» of one source: asked for its sample family's first answers (its search or index — no font file
 * in full), through the same paced network. Kept as the source's last test; a source that answers ends its rest.
 */
export async function testSource(id: string): Promise<{ result: ProbeResult; ms: number }> {
  const d = D(); const def = d.sources.find((x) => x.id === id); if (!def) return { result: 'failed', ms: 0 };
  if (!d.online()) return { result: 'offline', ms: 0 };
  const t = d.clock.now(); const r = await probe(def, def.sample || 'Roboto', Q().gate(await d.net()), d.origins[id]).catch((): ProbeResult => 'failed');
  const ms = Math.max(0, d.clock.now() - t); S().tested(id, r, ms); return { result: r, ms };
}

/* ---------- the plan: which sources, in what order, for one family ---------- */
const SUB_SCRIPT: Record<string, Script> = { arabic: 'arabic', japanese: 'cjk', korean: 'cjk', 'chinese-simplified': 'cjk', cyrillic: 'cyrillic', greek: 'greek', hebrew: 'hebrew', thai: 'thai' };
/** The scripts a family is wanted for: those of its lines (beyond Latin) and of its own name's letters. */
export function scriptsWanted(family: string, subsets?: string[]): Set<Script> {
  const w = new Set<Script>(); for (const x of subsets ?? []) if (SUB_SCRIPT[x]) w.add(SUB_SCRIPT[x]);
  if (/[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(family)) w.add('cjk'); if (/[\u0600-\u06ff\u0750-\u077f]/.test(family)) w.add('arabic');
  if (/[\u0400-\u04ff]/.test(family)) w.add('cyrillic'); if (/[\u0370-\u03ff]/.test(family)) w.add('greek'); if (/[\u0590-\u05ff]/.test(family)) w.add('hebrew'); if (/[\u0e00-\u0e7f]/.test(family)) w.add('thai');
  return w;
}
/** A source that cannot have the name (its first address is none, by the name, its family alone, or another name). */
function cannotHave(def: SourceDef, family: string): boolean {
  if (def.kind !== 'index') return false;
  try { return [...askNames(family), ...aliasesOf(family)].every((n) => !def.direct?.(n) && def.first(n) === null); } catch { return false; }
}
/** A source of the wanted script itself, not a catalogue of every script. */
const madeFor = (d: SourceDef, want: Set<Script>): boolean => !!want.size && !!d.scripts?.length && !d.scripts.includes('all') && d.scripts.some((x) => x !== 'latin' && want.has(x));
/** Copies of one catalogue asked for a font before the rest of them are taken to lack it too. */
const COPIES = 2;
/**
 * The sources to ask for one family, in order: those on (the user's order), less those that cannot have the name, rest
 * after failing, or said in the last 12 hours that they lack it (`force`: those asked again); those for the family's
 * scripts first (a catalogue of every script among them), Latin-only ones next, those of other scripts last; within
 * that — a source made for the script right after the first catalogue: a face named by an Arabic or a Japanese foundry
 * is on none of the open catalogues, and thirty of those would use up the search's time before it — by how often each had the font and how fast (stats.ts — the user's order as the prior, so it stands while
 * nothing is known); a source of split files last whatever the order.
 */
export function plan(family: string, subsets: string[] | undefined, p: Pick<OnlinePrefs, 'sources'>, all: SourceDef[], st: Pick<Stats, 'resting' | 'lacks' | 'score'>, force: boolean, says?: Lists['says']): { ask: SourceDef[]; resting: SourceDef[]; /** What the kept lists say: a source has it, or those with a list lack it. */ known?: 'has' | 'lacks' } {
  const on = orderedSources(p, all); const key = normFamily(family); const want = scriptsWanted(family, subsets);
  const tier = (d: SourceDef): number => {
    const sc = d.scripts ?? []; if (!sc.length || sc.includes('all')) return 0;
    if (want.size) return [...want].some((w) => sc.includes(w)) ? 0 : sc.includes('latin') ? 1 : 2;
    return sc.includes('latin') ? 0 : 2;
  };
  const resting: SourceDef[] = []; const ask: { d: SourceDef; t: number; s: number; i: number }[] = [];
  // (The lists kept on the device: a source whose list has the name first, one whose list lacks it not asked — but one
  // copy of a catalogue, which may hold a family newer than the list; the user's «again» asks them all the same.)
  let known: 'has' | 'lacks' | undefined; const copy = new Set<string>();
  on.forEach((d, i) => {
    if (cannotHave(d, family) || (!force && st.lacks(d.id, key))) return;
    const say = says?.(d, family) ?? null; if (say === 'has' || (say && !known)) known = say; if (d.table) known = 'has';
    if (say === 'lacks' && !force) { if (!d.copyOf || copy.has(d.copyOf)) return; copy.add(d.copyOf); }
    if (st.resting(d.id)) { resting.push(d); return; }
    const s = st.score(d.id, 1 - (0.5 * i) / Math.max(1, on.length)) + (say === 'has' ? 2 : 0); const t = d.table || say === 'has' ? 0 : tier(d);
    ask.push({ d, t, s: d.table ? 2 : t === 0 && madeFor(d, want) ? Math.max(s, Math.min(s + 0.3, 0.995)) : s, i });
  });
  const split = (d: SourceDef) => d.kind === 'catalogue' && d.split === true;
  ask.sort((a, b) => Number(split(a.d)) - Number(split(b.d)) || a.t - b.t || b.s - a.s || a.i - b.i);
  return { ask: ask.map((x) => x.d), resting, ...(known ? { known } : {}) };
}
export const _queue = (): Queue => Q();

/* ---------- states and their listeners ---------- */
const states = new Map<string, FamilyState>();
const subs = new Set<(s: FamilyState) => void>();
/** Told each family's state as it changes; returns the unsubscribe. */
export function subscribe(fn: (s: FamilyState) => void): () => void { subs.add(fn); return () => { subs.delete(fn); }; }
/** (By the name as the player looks for it: «Foo» and «Foo Extra Bold» are two rows, two answers.) */
export const stateOf = (family: string): FamilyState | undefined => states.get(normName(family));
export const allStates = (): FamilyState[] => [...states.values()];
/** (Tests) How many listeners are subscribed now. */
export const _subCount = (): number => subs.size;
/** (Tests) A family's state told as if the engine had reached it. */
export function _tell(s: FamilyState): void { tell(s); }
const tell = (s: FamilyState): void => { states.set(normName(s.family), s); for (const f of [...subs]) { try { f(s); } catch { /* one listener's fault */ } } };

/* ---------- fonts in use (never removed from the cache) ---------- */
const held = new Map<string, number>();
/** These families are in use (a subtitle on screen) until the returned release is called. */
export function holdFonts(families: string[]): () => void {
  const ks = [...new Set(families.map(normFamily).filter(Boolean))]; for (const k of ks) held.set(k, (held.get(k) ?? 0) + 1);
  let done = false; return () => { if (done) return; done = true; for (const k of ks) { const n = (held.get(k) ?? 1) - 1; if (n > 0) held.set(k, n); else held.delete(k); } };
}
const isHeld = (family: string): boolean => held.has(normFamily(family)) || isChosen(family);
// (Tests: the engine handed to a test page that asked for it before the app started — nothing of it otherwise.)
{ const g = globalThis as { __ktFontNetTest?: boolean; __ktFontNet?: unknown }; if (g.__ktFontNetTest) g.__ktFontNet = { _configure, _tell, _subCount, ensureFonts: (f: string[], o?: { force?: boolean }) => ensureFonts(f, o), openCheck: (o: Parameters<typeof openCheck>[0]) => openCheck(o), openCheckWindow: (o: Parameters<typeof openCheckWindow>[0]) => openCheckWindow(o), _pause: (h: string, u?: string, f?: string) => Q().pause(h, u, f), _opening: () => _opening(), stateOf: (f: string) => stateOf(f), sourceDefs: () => D().sources, sourceStats: () => S().all(), fetchedFonts: () => fetchedFonts(), retryHolders: () => retryHolders, openList: (rep: unknown, fb = 'Fallback') => import('./ui').then((m) => { m.fontsListSheet({ report: () => rep as import('../fontResolve').FontReport, fallback: () => fb, want: () => undefined }); }) }; }
/* ---------- the fetched fonts (Settings) ---------- */
export type { StoredFont } from './store';
/** The fonts fetched and kept, newest first. */
export async function fetchedFonts(): Promise<import('./store').StoredFont[]> { return (await D().store.list()).sort((a, b) => b.fetchedAt - a.fetchedAt); }
/** Fetched fonts removed (all of them when no ids are given, but those in use); their families forgotten here. */
export async function removeFetched(ids?: string[]): Promise<number> {
  const list = await D().store.list(); const pick = list.filter((x) => (ids ? ids.includes(x.id) : !isHeld(x.family)));
  const gone = await D().store.remove(pick.map((x) => x.id));
  for (const x of list) if (gone.includes(x.id)) states.delete(normName(x.family));
  return gone.length;
}
/** A paused host's source: its definition, its hosts (with a test's origin), the page to show (the source's page that
 *  showed the check, on one of its own hosts, else its search page for the family) and, when the check was met at the
 *  file, the file's address (on its hosts too). */
function checkPlace(host: string, family?: string): { def: SourceDef; hosts: string[]; url: string | null; file: string | null } | null {
  const d = D();
  const own = (u: string | null, hosts: Set<string>): string | null => { if (!u) return null; try { const x = new URL(u); return /^https?:$/.test(x.protocol) && hosts.has(x.host.toLowerCase()) ? x.href : null; } catch { return null; } };
  for (const def of d.sources) {
    if (def.kind === 'catalogue' || def.kind === 'index') continue;
    const origin = d.origins[def.id] ?? def.origin; let mine = ''; try { mine = new URL(origin).host.toLowerCase(); } catch { continue; }
    const hosts = new Set([mine, ...def.hosts.map((x) => x.toLowerCase())]); if (!hosts.has(host)) continue;
    let url = own(Q().checkUrl(host), hosts);
    if (!url) { try { url = new URL(def.search(family || '', 1), origin).href; } catch { url = null; } }
    return { def, hosts: [...hosts], url, file: own(Q().checkFile(host), hosts) };
  }
  return null;
}
const checkAddress = (host: string, family?: string): string | null => checkPlace(host, family)?.url ?? null;
const opening = new Set<string>();
/** (Tests) How many check pages are open now. */
export const _opening = (): number => opening.size;
/**
 * A host's check page («needs you»), by the user's hand only: the source's own page that showed it, in the app's own
 * page view, titled `title`. Nothing in it is passed, clicked or timed by the app; no script, no header. When the user
 * has closed it, `finished` asks him whether he passed it: only his «yes» resumes the host, and the family is asked
 * again once — a check shown again leaves it «needs you» (never opened again by itself). His «no» (or the page closed
 * without it): nothing sent. One page per host at a time. Resolves with his answer.
 */
export async function openCheck(o: { host: string; family?: string; title: string; finished: () => Promise<boolean> }): Promise<boolean> {
  const host = (o.host || '').toLowerCase(); if (!host || opening.has(host)) return false;
  opening.add(host);
  try {
    const url = checkAddress(host, o.family);
    if (url) await D().pageView().then((v) => v.open(url, o.title)).catch(() => false);
    const yes = await o.finished().catch(() => false);
    // (His «no»: the families waiting on that host are drawn in their stand-in, said so; «Search again» still asks.)
    if (!yes) { for (const s of [...states.values()]) if (s.state === 'needsUser' && s.host === host && s.twin) tell({ ...s, state: 'replaced' }); return false; }
    resumeHost(host);
    // (Every family waiting on that host asked again — one check for the whole subtitle, not one per font.)
    const waiting = [...states.values()].filter((s) => s.state === 'needsUser' && s.host === host).map((s) => s.family);
    const fams = [...new Set([...(o.family ? [o.family] : []), ...waiting])];
    if (fams.length) await ensureFonts(fams, { force: true }).catch(() => ({}));
    return true;
  } finally { opening.delete(host); }
}
/** What became of one file the check window caught: saved for these families, or discarded (another font, too big,
 *  not a font). */
export interface CaughtResult { name: string; result: 'saved' | 'wrongFont' | 'tooBig' | 'failed'; families: string[] }
/**
 * The computer's check page (FONTNET-G): the source's page in the shell's own check window, which carries on as a
 * browser does — the user passes the check himself and downloads the font there; the window's own downloads are kept in
 * the app's folder and picked up here. When the check was met at the file (its address known), `ask` offers to send the
 * still-open window there; only his «yes» sends it, once, and only to an address on the source's own hosts. Each file
 * caught is verified as every download is (first bytes, zip rules, its name table) against the family asked and the
 * others the subtitle still misses (`others`); a match is kept with source = that source and the family is 'saved'; any
 * other file is discarded ('wrongFont'). Closed with nothing kept: the family stays «needs you»; nothing opens by
 * itself. The host stays paused (the app's own requests do not share the window's session). Null where the shell has
 * no check window (then openCheck is used).
 */
export async function openCheckWindow(o: { host: string; family: string; title: string; others?: () => string[]; ask?: (closed: Promise<void>) => Promise<boolean>; onFile?: (r: CaughtResult) => void; onOpen?: (fileKnown: boolean) => void }): Promise<{ saved: string[]; results: CaughtResult[] } | null> {
  const host = (o.host || '').toLowerCase(); if (!host || opening.has(host)) return null;
  const place = checkPlace(host, o.family); if (!place?.url) return null;
  const view = await D().pageView().catch(() => null);
  const win = view?.checkWindow?.({ url: place.url, title: o.title, hosts: place.hosts }) ?? null; if (!win) return null;
  opening.add(host);
  try { o.onOpen?.(!!place.file); } catch { /* the screen's */ }
  const results: CaughtResult[] = []; const saved = new Set<string>(); const seen = new Set<string>();
  let closed = false; let wake: (() => void) | null = null;
  const closedP = win.done.then(() => { closed = true; wake?.(); });
  const take = async (f: CaughtFile): Promise<void> => {
    if (seen.has(f.path)) return; seen.add(f.path);
    const r = await caught(f, win, [o.family, ...(o.others?.() ?? [])], place.def.id, host).catch((): CaughtResult => ({ name: f.name, result: 'failed', families: [] }));
    results.push(r); for (const x of r.families) saved.add(x);
    try { o.onFile?.(r); } catch { /* the screen's */ }
  };
  try {
    // (His «yes» while the window is open: the window sent to the file's address, once.)
    if (place.file && o.ask) {
      const file = place.file;
      void o.ask(closedP).then(async (yes) => { if (yes && !closed) await win.go(file); }).catch(() => undefined);
    }
    while (!closed) {
      const st = await win.files(); for (const f of st.files) await take(f);
      if (closed) break;
      await Promise.race([D().tick(700), new Promise<void>((r) => { wake = r; })]); wake = null;
    }
    for (const f of await win.done) await take(f);
    return { saved: [...saved], results };
  } finally {
    await win.clear().catch(() => undefined);
    opening.delete(host);
  }
}
/** One caught file read and verified for each family wanted; kept for those it is; the read copy then let go. */
async function caught(f: CaughtFile, win: { read(p: string): Promise<Uint8Array> }, wanted: string[], source: string, host: string): Promise<CaughtResult> {
  const d = D(); const fams: string[] = []; const keys = new Set<string>(); for (const x of wanted) { const k = normName(x); if (k && !keys.has(k)) { keys.add(k); fams.push(x); } }
  if (f.bytes > 40 << 20) return { name: f.name, result: 'tooBig', families: [] };
  const bytes = await win.read(f.path); const out: string[] = []; let big = false;
  for (const family of fams) {
    const v = await verifyDownload(bytes, f.name, family, { familyNames: d.familyNames, maxBytes: 40 << 20, subsets: ctxOf.get(normName(family))?.subsets });
    if (v.result === 'tooBig') big = true;
    if (v.result !== 'saved' || !v.files?.length) continue;
    const s = await d.store.save(v.files, { family, source }).catch(() => ({ state: 'failed' as const, ids: [] }));
    if (s.state !== 'saved' && s.state !== 'present') continue;
    if (s.state === 'saved' && d.prefs().keep) void d.keepOut(s.ids).catch(() => undefined);
    Q().clearMiss(normFamily(family)); out.push(family);
    tell({ family, state: 'saved', source, host, tried: [] });
  }
  if (out.length) { void d.capBytes().then((cap) => d.store.evict(cap, isHeld)).catch(() => undefined); try { d.onReady(); } catch { /* the player gone */ } return { name: f.name, result: 'saved', families: out }; }
  return { name: f.name, result: big ? 'tooBig' : 'wrongFont', families: [] };
}
/* ---------- the user's word on a font ---------- */
/** The fonts most like a name's, nearest first: the device's (`computer`: its installed ones too) and open ones. */
export async function likeOffers(asked: string, o: { computer?: boolean; max?: number } = {}): Promise<LikeOffer[]> {
  const c = ctxOf.get(normName(asked)) ?? { ar: null }; const base = likeDeps(c.subsets, c.ar);
  const here = async () => { const own = await base.here(); if (!o.computer) return own; const F = await import('../fonts'); const FS = await import('../fontSources'); return [...own, ...(await F.systemFonts().catch(() => [])).filter((x) => x.families.length).map((x) => ({ family: x.families[0], names: x.families, ref: `path:${x.path}`, size: x.size, computer: true, read: () => FS.fontBytes(`path:${x.path}`) }))]; };
  return (await (await import('./like')).offersFor(asked, c, { ...base, here }, o.max)).list;
}
/**
 * «Not this one»: the font drawn for a name is not the one asked for. Its files are marked so that they are never taken
 * for that name again (the same face in another file neither), the copies the app fetched removed, and the name looked
 * for again: the next best source, or the next look-alike. A file of the user's own is only set aside, never removed.
 * 'none': nothing was drawn for it that could be refused.
 */
export async function notThis(asked: string, o: { text?: string } = {}): Promise<'again' | 'none'> {
  const d = D(); const id = normName(asked); const like = likeFor(asked); const files = await d.store.here();
  if (like) {
    const k = normName(like.family); const f = files.find((x) => x.names.some((n) => normName(n) === k)); const b = await f?.read().catch(() => null);
    if (b) refuse(asked, [{ bytes: b, name: like.family }]); else return 'none'; setLike(asked, null);
  } else {
    const its = files.filter((x) => x.names.some((n) => normName(n) === id)); if (!its.length) return 'none'; const kept = await d.store.list(); const gone: string[] = [];
    for (const f of its.slice(0, 32)) { const b = await f.read().catch(() => null); if (!b) continue; const own = kept.find((x) => `db:${x.id}` === f.ref); refuse(asked, [{ bytes: b, ...(own ? {} : { ref: f.ref }), name: own?.source }]); if (own) gone.push(own.id); }
    if (gone.length) await d.store.remove(gone);
  }
  toldPresent.delete(id); states.delete(id); Q().clearMiss(normFamily(asked)); await import('../subFont').then((m) => m.mpvForget([asked])).catch(() => undefined);
  try { d.onReady(); } catch { /* the player gone */ } await ensureFonts([asked], { force: !like, text: o.text }); return 'again';
}
/** Fonts refused for a name allowed again, and looked for again. */
export async function allowAgain(asked: string): Promise<void> { await unrefuse(asked); toldPresent.delete(normName(asked)); Q().clearMiss(normFamily(asked)); await ensureFonts([asked], { force: true }); }
/* ---------- offline families asked again when the connection is back ---------- */
let retryHolders = 0;
const onBack = (): void => { const fams = [...states.values()].filter((s) => s.state === 'offline').map((s) => s.family); if (fams.length) void ensureFonts(fams).catch(() => undefined); };
/** While a player or the Fonts list is open: the families left «offline» asked again once the browser says the
 *  connection is back (its own `online` signal, as the rest of the app uses). One listener for all holders; it goes
 *  with the last release. */
export function retryWhenOnline(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  if (retryHolders++ === 0) window.addEventListener('online', onBack);
  let done = false; return () => { if (done) return; done = true; if (--retryHolders === 0) window.removeEventListener('online', onBack); };
}
/** (Tests) How many hold the retry now. */
export const _retryHolders = (): number => retryHolders;
/** The user passed a host's check page himself: it is asked again. */
export function resumeHost(host: string): void { Q().resume(host.toLowerCase()); }

/** The final state when no source had the font: a check page first (the user can act), then the most telling. */
const RANK: FontState[] = ['wrongFont', 'tooBig', 'unsupported', 'failed', 'notFound'];

/** A family found nowhere told: in its stand-in when there is one (an open twin fetched, or the app's own Arabic font
 *  for the faces bundledTwinOf lists — nothing fetched for those), else «not found». */
async function notFound(family: string, tried: FamilyState['tried'], subsets?: string[], ar?: boolean | null, itself = false): Promise<{ state: FontState; fresh: boolean }> {
  const tw = await standInFor(family, tried, subsets); if (tw) return tw;
  const on = D().prefs().twins !== false; const left = choiceFor(family)?.use === 'leave';
  // (The nearest font there is, when the name says what it looks like; never for one the user said to leave.)
  const near = on && !itself && !left && D().like ? await D().like!(family, { subsets, ar }, likeDeps(subsets, ar)).catch(() => null) : null;
  if (near) { tell({ family, state: 'replaced', twin: near.family, by: 'like', tried }); return { state: 'replaced', fresh: near.fresh }; }
  let own = on ? bundledTwinOf(family) : null;
  if (own) { const face = await D().scriptFace(true).catch(() => null); if (face) own = face; }
  // (By the script of its lines: the face the player draws them in, said — never left as a bare «not found».)
  if (!own && on && ar != null) { const face = await D().scriptFace(ar).catch(() => null); if (face) { tell({ family, state: 'replaced', twin: face, tried }); return { state: 'replaced', fresh: false }; } }
  if (own) { tell({ family, state: 'replaced', twin: own, tried }); return { state: 'replaced', fresh: false }; }
  tell({ family, state: 'notFound', tried }); return { state: 'notFound', fresh: false };
}

/** What like.ts asks of the engine: the fonts here, an open font fetched under its own name, the usual face. */
const likeDeps = (subsets?: string[], ar?: boolean | null): LikeDeps => ({
  here: async () => (await D().store.here()).filter((f) => f.names.length).map((f, i) => ({ family: f.names[0], names: f.names, ref: f.ref ?? `here:${i}`, size: f.size, read: f.read })),
  fetch: async (ask) => { const x = await itself(ask, false, subsets, ar); return x.state === 'saved' ? true : x.state === 'present' ? null : false; },
  main: (arabic) => D().scriptFace(arabic),
});
/** A font fetched for another name (the user's choice for it, its look-alike): by its own name alone — no choice, no
 *  look-alike of its own —, and once however many names want it. */
const nested = new Map<string, Promise<{ state: FontState; fresh: boolean }>>();
function itself(family: string, force: boolean, subsets?: string[], ar?: boolean | null): Promise<{ state: FontState; fresh: boolean }> {
  const k = normName(family); let p = nested.get(k); if (!p) { p = oneFamily(family, force, subsets, ar, true).catch(() => ({ state: 'failed' as FontState, fresh: false })).finally(() => { nested.delete(k); }); nested.set(k, p); } return p;
}
/** A name the user chose a font for: that font, fetched when it is not here (a backup put back on another device). */
async function byChoice(family: string, c: FontChoice, force: boolean, subsets?: string[], ar?: boolean | null): Promise<{ state: FontState; fresh: boolean }> {
  const twin = c.family!; const id = normName(family); const here = c.computer || (await D().store.has(twin)); const x = here ? null : await itself(twin, force, subsets, ar);
  if (x && x.state !== 'saved' && x.state !== 'present') { tell({ ...(stateOf(twin) ?? { tried: [] }), family, state: x.state === 'replaced' ? 'notFound' : x.state, twin, by: 'choice' }); return { state: x.state === 'replaced' ? 'notFound' : x.state, fresh: false }; }
  tell({ family, state: 'replaced', twin, by: 'choice', tried: [] }); const first = !toldPresent.has(id); toldPresent.add(id); return { state: 'replaced', fresh: !!x || first };
}
/** Said «present» once already: the player told of it, and not again (it looks, asks, and is told — once). */
const toldPresent = new Set<string>();
/** The families searched for now, and those another's archive has just given (their search stops there). */
const seeking = new Map<string, string>(); const given = new Set<string>();
/** Each running search's end, called once it has its font: nobody waits for the sources still answering. */
const enders = new Map<string, () => void>();
/** A font here under another name kept under the one asked: libass and mpv find a font by its own names alone, so
 *  «Foo Extra Bold», or «Foo» for «AF_Foo», would be there and still not drawn. `weak`: also without the weight asked. */
async function fromHere(family: string, subsets: string[] | undefined, weak: boolean): Promise<{ state: FontState; fresh: boolean } | null> {
  const d = D(); const n = await d.store.near(family, refuserOf(family)).catch(() => null); if (!n || n.score < STRONG || !n.files.length) return null;
  // (Only what can be renamed: a collection or a web font would be stored again as it is, and asked for again without end.)
  const pick = n.files.filter((b) => /^(ttf|otf)$/.test(fileKind(b) ?? '') && covers(b, subsets)); if (!pick.length) return null;
  const w = weightOf(family) ?? letterWeight(family);
  if (w && !weak) { const { faceStyle } = await import('../fontSet'); if (!pick.some((b) => Math.abs((faceStyle(b)?.weight ?? 400) - w) <= 100)) return null; }
  const files = forLibass(pick.map((bytes, i) => ({ name: `near${i}.ttf`, bytes })), family);
  const s = await d.store.save(files, { family, source: 'app' }).catch(() => null); if ((s?.state !== 'saved' && s?.state !== 'present') || !(await d.store.has(family))) return null;
  await dropLike(family); tell({ family, state: 'present', tried: [] }); return { state: 'present', fresh: true };
}
async function oneFamily(family: string, force: boolean, subsets?: string[], ar?: boolean | null, itself = false): Promise<{ state: FontState; fresh: boolean }> {
  const d = D(); const q = Q(); const key = normFamily(family); const id = normName(family); const p = d.prefs();
  const tried: FamilyState['tried'] = [];
  // (The user's own choice for the name first; one he left alone is not looked for, unless it is here already.)
  const chosen = itself ? undefined : choiceFor(family); if (chosen?.use === 'font' && normName(chosen.family!) !== id) return byChoice(family, chosen, force, subsets, ar);
  // (Here, and still asked for: it came after the player last looked — told once, so it looks again.)
  if (await d.store.has(family, refusalsOf(family).flatMap((x) => (x.ref ? [x.ref] : [])))) { await d.store.touch(family); await dropLike(family); const first = !toldPresent.has(id); toldPresent.add(id); tell({ family, state: 'present', tried }); return { state: 'present', fresh: first }; }
  if (chosen?.use === 'leave') { const face = await d.scriptFace(ar ?? !!subsets?.includes('arabic')).catch(() => ''); tell({ family, state: 'replaced', twin: face, by: 'choice', tried }); return { state: 'replaced', fresh: false }; }
  if (!isBlocked(family)) { const here = await fromHere(family, subsets, false); if (here) return here; }
  const miss = force ? null : q.missOf(key);
  if (miss) {
    if (miss.state === 'notFound' || miss.state === 'replaced') return notFound(family, tried, subsets, ar, itself);
    tell({ family, state: miss.state as FontState, tried }); return { state: miss.state as FontState, fresh: false };
  }
  // (A family never fetched: not asked of any source.)
  if (isBlocked(family)) return notFound(family, tried, subsets, ar, itself);
  if (!d.online() || (p.wifiOnly && d.isPhone() && d.metered())) { tell({ family, state: 'offline', tried }); return { state: 'offline', fresh: false }; }
  given.delete(id); seeking.set(id, family);
  let gone = false;
  try { return await search(); } finally { gone = true; seeking.delete(id); given.delete(id); enders.delete(id); }
  async function search(): Promise<{ state: FontState; fresh: boolean }> {
  await L().load(); const paced = (await line())(force); let needsUser = false; let pausedHost = '';
  const seen = new Set<FontState>();
  /** The files kept from one source, and the row told; null: the store refused them. */
  const keepFrom = async (def: SourceDef, host: string, r: FetchOutcome): Promise<{ state: FontState; fresh: boolean } | null> => {
    // (A face without the Arabic letters its lines need: the app's Arabic face joins it under the family's own name, at
    // the heaviest weight libass reads as one (900: above it, libass 0.17 took the copy as the face a line starts in, so
    // a Latin line's digits and punctuation were Uthman's) so the family's own face still wins every letter it has — libass takes a missing letter from
    // another face of the same family — and sized to its line box as the player's own set does (fontSet.ts).)
    let files = r.files ?? []; let arabicIn: string | undefined;
    if (subsets?.includes('arabic') && files.length && !files.some((f) => covers(f.bytes, ['arabic']))) {
      const ab = await d.arabicBytes().catch(() => null); const S = ab ? await import('../fontSet') : null; const c = ab && S ? S.intoSet(ab, 0, family.trim(), (() => { const box = files[0] ? S.lineBox(files[0].bytes) : null; return box ? { scale: 1 / S.LATIN_BESIDE_UTHMAN, box } : undefined; })(), { weight: 900, italic: false }) : null;
      if (c) { files = [...files, { name: S!.setFileName(9, `${family}-arabic`), bytes: c }]; arabicIn = (await d.scriptFace(true).catch(() => '')) || undefined; }
    }
    const s = await d.store.save(files, { family, source: def.id }).catch(() => ({ state: 'failed' as const, ids: [] }));
    if (s.state === 'saved' || s.state === 'present') {
      if (s.state === 'saved' && p.keep) void d.keepOut(s.ids).catch(() => undefined);
      q.clearMiss(key); await dropLike(family); tell({ family, state: 'saved', source: def.id, host, ...(arabicIn ? { arabicIn } : {}), tried });
      void d.capBytes().then((cap) => d.store.evict(cap, isHeld)).catch(() => undefined);
      return { state: 'saved', fresh: true };
    }
    seen.add(s.state === 'tooBig' ? 'tooBig' : 'failed'); return null;
  };
  // (Within the family, best first: static files with the letters needed, taken at once; a variable file — libass draws
  // its default face only and makes a bold one up — kept aside while the next sources are asked for static ones; a face
  // of the name that lacks the letters needed kept aside last — only one with Latin letters: a symbol-encoded face draws none. Whatever is kept aside is used when nothing better came.)
  type Aside = { def: SourceDef; host: string; r: FetchOutcome; rank: number };
  let aside = null as Aside | null; // (set by the answers' handler)
  const { ask, resting, known } = plan(family, subsets, p, d.sources, S(), force, L().says); const width = known === 'has' ? 1 : known === 'lacks' ? d.concurrency : Math.min(d.width, d.concurrency);
  for (const def of resting) tried.push({ source: def.id, result: 'resting' });
  // (Several sources at once, each answer handled in turn; once one is kept no new request leaves for this family and
  // the answers still coming are let go.)
  let done = null as { state: FontState; fresh: boolean } | null; let offline = false as boolean; let cut = false; let answered = 0; const t0 = d.clock.now();
  // (A host that gave no answer in time, or has no address, is that source's fault while others answer; only when none
  // does is the device taken for offline.)
  let reached = 0; const mute = new Set<string>();
  // (Past the search's time no page or index request leaves either — a source in the middle of its walk stops there; a
  // file already found is still fetched, with its own time limit.)
  const over = (): boolean => gone || !!done || offline || given.has(id);
  const stop = (): boolean => { if (!over() && d.clock.now() - t0 > d.budgetMs) cut = true; return over() || cut; };
  // (The row: a file on its way, and how much of it when it comes in pieces.)
  let files = 0; const loading = (percent?: number): void => { const s = states.get(id); if (!over() && s?.state === 'searching') tell({ ...s, loading: files ? { ...(percent !== undefined ? { percent } : {}) } : undefined }); };
  const net = steady(paced, { sleep: d.clock.sleep, online: d.online, stop: over, told: (got, total) => loading(Math.floor((100 * got) / total)) });
  const guard: Net = {
    text: (u) => (stop() ? Promise.reject(new Error('stopped')) : net.text(u)),
    bytes: async (u, m) => { if (over()) throw new Error('stopped'); files++; loading(); try { return await net.bytes(u, m); } finally { files--; loading(); } },
  };
  /** Copies of a catalogue that have said they lack it. */
  const lacking = new Map<string, number>(); const want = scriptsWanted(family, subsets);
  /** A check is the user's to pass only where the font could be: not on a site of Latin faces for an Arabic one. */
  const worth = (x: SourceDef): boolean => !want.size || !x.scripts?.length || x.scripts.includes('all') || [...want].some((w) => x.scripts!.includes(w));
  let turn: Promise<unknown> = Promise.resolve();
  const handle = async (def: SourceDef, host: string, r: FetchOutcome): Promise<void> => {
    // (Fonts of the subtitle's other families in the same archive: kept for them, whatever became of this one.)
    for (const x of r.extra ?? []) {
      const k = normName(x.family); if (!seeking.has(k) || given.has(k)) continue;
      const no = refuserOf(x.family); const its = no ? x.files.filter((f) => !no(f.bytes)) : x.files; if (!its.length) continue;
      // (Without the letters its own lines need: left to its own search, which may find a better one.)
      if (!its.some((f) => covers(f.bytes, ctxOf.get(k)?.subsets))) continue;
      const s = await d.store.save(its, { family: x.family, source: def.id }).catch(() => null); if (s?.state !== 'saved' && s?.state !== 'present') continue;
      if (s.state === 'saved' && p.keep) void d.keepOut(s.ids).catch(() => undefined);
      given.add(k); enders.get(k)?.(); q.clearMiss(normFamily(x.family)); await dropLike(x.family); tell({ family: x.family, state: 'saved', source: def.id, host, tried: [] }); arrived();
    }
    if (over()) return;
    tried.push({ source: def.id, result: r.result });
    if (r.result === 'saved' && r.files?.length) {
      if (r.files.every((f) => isVariable(f.bytes))) { if (!aside || aside.rank < 2) aside = { def, host, r, rank: 2 }; return; }
      const k = await keepFrom(def, host, r); if (k) { done = k; end(); } return;
    }
    if (r.result === 'wrongFont' && r.why === 'script' && r.files?.some((f) => hasLatin(f.bytes))) { if (!aside) aside = { def, host, r: { ...r, result: 'saved' }, rank: 1 }; seen.add('wrongFont'); return; }
    if (r.result === 'challenge') { q.pause(host, r.url, r.file); if (worth(def)) { needsUser = true; pausedHost ||= host; } return; }
    if (r.result === 'offline') { mute.add(host); if (!d.online() || (!reached && mute.size >= 8)) { offline = true; end(); } return; }
    if (r.result === 'notFound' && def.copyOf) lacking.set(def.copyOf, (lacking.get(def.copyOf) ?? 0) + 1);
    seen.add(r.result === 'refused' ? 'failed' : r.result === 'saved' ? 'notFound' : r.result as FontState);
  };
  const one = async (def: SourceDef): Promise<void> => {
    const origin = d.origins[def.id] ?? def.origin; const host = new URL(origin).host.toLowerCase();
    if (q.paused(host)) { if (worth(def)) { needsUser = true; pausedHost ||= host; } tried.push({ source: def.id, result: 'paused' }); return; }
    const t = d.clock.now();
    const go = () => fetchFrom(def, family, guard, { familyNames: d.familyNames, maxBytes: 40 << 20, origin, subsets, refuse: refuserOf(family), others: () => [...seeking].filter(([k]) => k !== id && !given.has(k)).map(([, f]) => f) }).catch((): FetchOutcome => ({ result: 'failed', host })); let r = await go();
    // (A file gone from where a kept page said it is: the page asked for again, once.)
    if (r.result === 'failed' && !over()) { const pg = samePage(def); if (pg && L().stale(new URL(pg, origin).href)) { memo.text.clear(); r = await go(); } }
    if (over() && !r.extra) return;
    // (A walk stopped by the search's time is no answer: neither the source's failure nor its «not found».)
    if (cut && r.result !== 'saved' && !r.extra) return;
    if (r.result !== 'offline' && r.result !== 'failed') reached++;
    S().record(def.id, r.result === 'offline' && reached && d.online() ? 'failed' : r.result, Math.max(0, d.clock.now() - t), key);
    const h = turn.then(() => handle(def, host, r)); turn = h.catch(() => undefined); await h;
    answered++; if (!over()) tell({ family, state: 'searching', tried, progress: { done: answered, total: ask.length }, ...(files ? { loading: states.get(id)?.loading ?? {} } : {}) });
  };
  const running = new Set<Promise<void>>(); let end = (): void => undefined; const ended = new Promise<void>((r2) => { end = r2; }); enders.set(id, end);
  /** The first of these to come about: one of the asks answered, the font here, the time given gone by. */
  const next = async (ms?: number, all = false): Promise<void> => { let tm: ReturnType<typeof setTimeout> | undefined; await Promise.race([ended, all ? Promise.all(running) : Promise.race(running), ...(ms === undefined ? [] : [new Promise<void>((r2) => { tm = setTimeout(r2, ms); })])]); clearTimeout(tm); };
  const flyingCopies = new Map<string, number>(); const split = (x: SourceDef): boolean => x.kind === 'catalogue' && x.split === true;
  tell({ family, state: 'searching', tried, progress: { done: 0, total: ask.length } });
  const line2 = [...ask]; const later = new Set<SourceDef>();
  while (line2.length) {
    if (stop()) break;
    if (running.size >= Math.max(1, d.concurrency)) await next();
    else if (running.size >= Math.max(1, width)) await next(d.hedgeMs);
    if (stop()) break;
    const def = line2.shift()!; const c = def.copyOf;
    if (c && (lacking.get(c) ?? 0) >= COPIES) { answered++; continue; }
    // (No more copies of one catalogue asked at once than are needed to know: the others wait for what those say.)
    if (c && (lacking.get(c) ?? 0) + (flyingCopies.get(c) ?? 0) >= COPIES) { if (line2.some((x) => !later.has(x))) { later.add(def); line2.push(def); continue; } await next(); line2.unshift(def); continue; }
    // (A source of split files once the others have said: a whole file is taken wherever one exists.)
    if (split(def) && running.size) { await next(2 * d.hedgeMs, true); if (stop()) break; }
    if (c) flyingCopies.set(c, (flyingCopies.get(c) ?? 0) + 1);
    const job: Promise<void> = one(def).catch(() => undefined).finally(() => { running.delete(job); if (c) flyingCopies.set(c, flyingCopies.get(c)! - 1); }); running.add(job);
  }
  if (running.size) await next(undefined, true); await Promise.race([turn, ended]);
  if (done) return done;
  if (given.has(id)) return { state: 'saved', fresh: true };
  if (!reached && mute.size && !needsUser) offline = true;
  if (offline && !aside) { tell({ family, state: 'offline', tried }); return { state: 'offline', fresh: false }; }
  if (aside) { const k = await keepFrom(aside.def, aside.host, aside.r); if (k) return k; }
  // (The nearest one already here, without the weight asked: better than another family's face.)
  { const here = await fromHere(family, subsets, true); if (here) return here; }
  // (A check to pass: the family waits for the user; meanwhile its lines are drawn in the face of their script, said.)
  if (needsUser) { const face = ar != null && p.twins !== false ? await d.scriptFace(ar).catch(() => null) : null; tell({ family, state: 'needsUser', host: pausedHost, ...(face ? { twin: face } : {}), tried }); return { state: 'needsUser', fresh: false }; }
  const state = RANK.find((s) => seen.has(s)) ?? 'notFound';
  // (A search cut short by its time, or with sources resting or not answering, keeps no miss: those are asked next time.)
  if (!cut && !resting.length && !mute.size) q.setMiss(key, state);
  // (Every source said «not found»: an open stand-in, when there is one and it can be drawn for this family alone.)
  if (state === 'notFound') return notFound(family, tried, subsets, ar, itself);
  tell({ family, state, tried });
  return { state, fresh: false };
  }
}

/** A family found nowhere drawn in its open stand-in: only with the switch on, a stand-in listed, the player able to
 *  take it for this family alone, and the stand-in here or fetched now (as any family: the sources in order). The row
 *  then says «replaced by», with the note. Null: none used. */
async function standInFor(family: string, tried: FamilyState['tried'], subsets?: string[]): Promise<{ state: FontState; fresh: boolean } | null> {
  const d = D(); const twin = twinOf(family); if (!twin || isBlocked(twin) || d.prefs().twins === false || normFamily(twin) === normFamily(family)) return null;
  if (!d.standIn) return null;
  const r = await Q().job(normFamily(twin), () => oneFamily(twin, false, subsets)).catch(() => ({ state: 'failed' as FontState, fresh: false }));
  if (r.state !== 'saved' && r.state !== 'present') return null;
  try { d.standIn(family, twin); } catch { return null; }
  tell({ family, state: 'replaced', twin, tried });
  return { state: 'replaced', fresh: r.fresh };
}

/* ---------- the player told: as fonts come, not after the slowest of them ---------- */
let owed = false; let readyTimer: ReturnType<typeof setTimeout> | null = null; let readyAt = 0;
/** Fonts coming close together redraw the subtitle once; the next ones no sooner than this. */
const READY_MS = 500; const AGAIN_MS = 3000;
function tellReady(): void { if (readyTimer) clearTimeout(readyTimer); readyTimer = null; if (!owed) return; owed = false; readyAt = Date.now(); try { D().onReady(); } catch { /* the player gone */ } }
function arrived(): void { owed = true; readyTimer ??= setTimeout(tellReady, Math.max(READY_MS, readyAt + AGAIN_MS - Date.now())); }

/** Per family: the subsets and the script of its lines, from the last subtitle text that named it. */
const ctxOf = new Map<string, { subsets?: string[]; ar: boolean | null }>();
/* ---------- priority: a playing video's families first; a finished download's after them ---------- */
let asking = 0; let idleWaiters: (() => void)[] = []; let lowChain: Promise<unknown> = Promise.resolve();
/** Resolves once no ask at normal priority is running. */
const idle = (): Promise<void> => (asking === 0 ? Promise.resolve() : new Promise((r) => { idleWaiters.push(r); }));
const askDone = (): void => { if (--asking > 0) return; renewSoon(); const w = idleWaiters; idleWaiters = []; for (const f of w) f(); };

/**
 * The fonts a subtitle (its text) or a list of families needs, fetched when missing. Resolves with each family's
 * final state (none when the feature is off — then no request leaves the device). `force`: a day's miss set aside.
 * `text`: the subtitle's text, when a list is given (a catalogue takes the subsets its letters need). `low`: in the
 * background, one family at a time, each only once no ask at normal priority is running (a finished download's
 * fonts wait for those a playing video needs). Saved fonts reach the player once, after the batch.
 */
export async function ensureFonts(input: string[] | string, o: { force?: boolean; text?: string; low?: boolean } = {}): Promise<Record<string, FontState>> {
  if (o.low) return ensureLow(input, o);
  asking++;
  try { return await ensureNow(input, o); } finally { askDone(); }
}
async function ensureLow(input: string[] | string, o: { force?: boolean; text?: string }): Promise<Record<string, FontState>> {
  const run = lowChain.then(async () => {
    const out: Record<string, FontState> = {};
    const fams = await wanted(input); if (!fams) return out;
    for (const f of fams) { await idle(); Object.assign(out, await ensureNow([f], { ...o, text: o.text ?? (typeof input === 'string' ? input : undefined) })); }
    return out;
  });
  lowChain = run.catch(() => undefined); return run;
}
const setUp = async (): Promise<void> => { if (!namesReady) { prefsNow = await onlinePrefs(); namesReady = import('../fonts').then((F) => { D().familyNames = F.familyNames; }); } await namesReady; };
/** The families to ask (each once), or null when the feature is off. */
async function wanted(input: string[] | string): Promise<string[] | null> {
  // (Once: the settings read and the name-table reader loaded — also when a screen has asked the engine something first.)
  await setUp();
  if (!D().prefs().enabled) return null;
  // (From a subtitle: only the families its lines draw text in — a style no line uses is never asked.)
  const fams = typeof input === 'string' ? (await D().missing(input)).filter((f) => drawsText(input, f) !== false) : input;
  const uniq: string[] = []; const seen = new Set<string>(); for (const f of fams) { const k = normName(f); if (normFamily(f) && !seen.has(k)) { seen.add(k); uniq.push(f); } }
  return uniq;
}
async function ensureNow(input: string[] | string, o: { force?: boolean; text?: string }): Promise<Record<string, FontState>> {
  const uniq = await wanted(input); if (!uniq?.length) return {};
  const text = o.text ?? (typeof input === 'string' ? input : undefined); const subsets = text ? subsetsFor(text) : undefined;
  const release = holdFonts(uniq); const out: Record<string, FontState> = {}; const turns = new Map<string, Promise<unknown>>();
  try {
    await Promise.all(uniq.map(async (f) => {
      let mine = false; const k = normName(f); const n = normFamily(f);
      // (Two names of one family — «Foo», «Foo Bold» —: one after the other, so the second finds what the first fetched.)
      const before = turns.get(n); let free = (): void => undefined; turns.set(n, new Promise<void>((r) => { free = r; }));
      try {
        await before;
      // (Each family with the scripts of its own lines; a family asked again without the text, with those kept.)
      if (text) ctxOf.set(k, { subsets: subsetsOfFamily(text, f) ?? subsets, ar: arabicRuns(text, f) });
      const c = ctxOf.get(k) ?? { subsets, ar: null };
      const r = await Q().job(k, () => { mine = true; return oneFamily(f, !!o.force, c.subsets, c.ar); }).catch(() => ({ state: 'failed' as FontState, fresh: false }));
      out[f] = r.state; if (mine && r.fresh) arrived();
      } finally { free(); }
    }));
  } finally { release(); }
  // (The last of them: nothing more to wait for.)
  if (!seeking.size) tellReady();
  return out;
}
