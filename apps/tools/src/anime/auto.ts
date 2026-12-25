// Anime downloading the way the anime downloader and the media-server app do it: a range of episodes fetched in one go with the choices of the
// show (resolution, group, dubbed or not, words to require or avoid) — fillers left out when asked, episodes
// already downloaded skipped — and the same choices kept as a rule so new episodes come by themselves as they
// air (the media-server app's Auto Downloader, the anime downloader's tracking); when they are looked at is check/episodes.ts's.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { getSettings, updateSettings } from '../settings';
import { toast } from '../ui/dom';
import { t } from '../i18n';
import * as al from '../anilist';
import { request } from '../http';
import { favouritesAhead } from '../releases/ahead';
import { buildQuery, searchAll, rank, byWorth, bluRayFirstOn, magnetOf, type TorrentResult } from './providers';
import { parseFilename, matchesEpisode, seasonFits, similar, subFit, readFit } from './anitomy';
import { showRefOf } from './epState';
import * as AS from '../downloads/autoState';
export { subFit };

export interface AutoRule extends AS.AutoStatus { anilistId: number; title: string; cover?: string; resolution: string; group: string; dub: 'any' | 'sub' | 'dub'; require: string; avoid: string; next: number; enabled: boolean; at?: number;
  /** The media-server app's finer rules: at least this many seeders; at most this size (MB); only these providers (names, comma-separated); taken this many hours after airing, not at once. */
  minSeeders?: number; maxSizeMb?: number; providers?: string; delayHours?: number;
  /** False: only a release cached on a debrid service, never a torrent (Harbor's allowP2p; TV follows have it too). */
  allowP2p?: boolean }
export const rules = (): AutoRule[] => (getSettings().animeAuto ?? []) as AutoRule[];
export const ruleOf = (id: number): AutoRule | undefined => rules().find((r) => r.anilistId === id);
export function saveRule(r: AutoRule): void { updateSettings({ animeAuto: [...rules().filter((x) => x.anilistId !== r.anilistId), r] }); }
export function dropRule(id: number): void { updateSettings({ animeAuto: rules().filter((x) => x.anilistId !== id) }); }

/** The season a show's own titles name («… 2nd Season», «… S3»), when they name one. */
export const seasonOfShow = (a: al.Anime): number | undefined => al.titlesOf(a).map((x) => parseFilename(x).season).find((x) => x !== undefined);
/** Where a show's numbers start and how many it has, as known so far (epState.ts seasonInfo keeps the walk), and its names. */
export function numbersOf(a: al.Anime): { offset?: number; count?: number; titles: string[] } { const r = showRefOf(a, []); return { titles: al.titlesOf(a), ...(r.offset ? { offset: r.offset } : {}), ...(a.episodes ? { count: a.episodes } : {}) }; }
/** The release that best fits an episode and the show's choices (null when none does). `season`: the show's season
 *  (a release naming another one is left out); `subLangs`: the reader's subtitle languages (the settings' by default). */
export function pickFor(rs: TorrentResult[], ep: number, c: Choices, allowBatch = false): TorrentResult | null { return fitsFor(rs, ep, c, allowBatch)[0] ?? null; }
type Choices = Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'> & Partial<Pick<AutoRule, 'minSeeders' | 'maxSizeMb' | 'providers'>> & { season?: number; subLangs?: string[];
  /** Where this season's numbers start and how many episodes it has: a release counted from the first season told from another episode's. */ offset?: number; count?: number;
  /** The show's own names: a favourite group's release goes first only under one of them. */ titles?: string[]; /** False: as if no group were starred. */ stars?: boolean };
/** Every release that fits, best first (pickFor's order). */
export function fitsFor(rs: TorrentResult[], ep: number, c: Choices, allowBatch = false): TorrentResult[] {
  const words = (s: string) => s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  const req = words(c.require), avoid = words(c.avoid); const provs = words(c.providers ?? '');
  const ok = rs.filter((r) => {
    if (c.minSeeders && (r.seeders ?? 0) < c.minSeeders) return false; if (c.maxSizeMb && r.size > c.maxSizeMb * 1048576) return false; if (provs.length && !provs.some((p) => r.provider.toLowerCase().includes(p))) return false;
    const p = parseFilename(r.title); const title = r.title.toLowerCase();
    // (A sure match — by the episode's own id — may carry no number, or the number counted from the first season; one that
    // names another episode of this season is not this one, however sure the source was.)
    const n = p.episode; const sure = r.accuracy === 'high' && !p.batch && (n === undefined ? r.type !== 'batch' : p.episodeEnd === undefined && n > ep && (c.offset ? n === ep + c.offset : c.count ? n > c.count : p.season === undefined));
    if (ep && !sure && !(n === ep && p.episodeEnd === undefined) && !(allowBatch && matchesEpisode(p, ep, c.season))) return false;
    if (r.accuracy !== 'high' && !seasonFits(p, c.season)) return false;
    if (c.resolution && !(r.resolution ?? p.resolution ?? '').startsWith(c.resolution)) return false;
    if (c.group && !(p.group ?? r.group ?? '').toLowerCase().includes(c.group.toLowerCase())) return false;
    const dubbed = p.audio !== 'sub' || /\b(dub|dubbed|eng[ .-]?dub)\b/i.test(r.title);
    if (c.dub === 'dub' && !dubbed) return false; if (c.dub === 'sub' && /\b(dub|dubbed)\b/i.test(r.title) && !/dual/i.test(r.title)) return false;
    if (req.some((w) => !title.includes(w))) return false; if (avoid.some((w) => title.includes(w))) return false;
    return true;
  });
  // (Subtitles in the reader's language, multi-subs or English first; a release with only foreign subtitles last.)
  let langs = c.subLangs; if (!langs) try { langs = getSettings().subLangs ?? []; } catch { langs = []; }
  const L = langs; const bd = bluRayFirstOn(), ranked = byWorth(ok, c.resolution, bd); const fit = new Map(ranked.map((r) => [r, subFit(r.title, L)]));
  // («Blu-ray first» is in rank's order already: within the same subtitle fit a Blu-ray release comes first.)
  const listed = ranked.map((r, i) => ({ r, i })).sort((x, y) => fit.get(y.r)! - fit.get(x.r)! || x.i - y.i).map((x) => x.r);
  // (A favourite group's own subtitles need not be the best fit, but in a language he reads.)
  const need = readFit(L); return c.stars === false ? listed : favouritesAhead(listed, c.resolution, bd, { one: !allowBatch && ep > 0, titles: c.titles, also: (r) => fit.get(r)! >= need });
}
/** Episodes of a show already among the downloads (by the show and episode they were added with). */
export async function downloadedEpisodes(anilistId: number): Promise<Map<number, Task>> {
  const out = new Map<number, Task>(); let tasks: Task[] = []; try { tasks = await getEngine().list(); } catch { /* none */ }
  for (const x of tasks) { const m = x.meta as { anilistId?: number; episode?: number } | undefined; if (m?.anilistId === anilistId && m.episode) out.set(m.episode, x); }
  return out;
}
/** A release added for an episode (or `eps`, a batch's wanted ones): from a batch, only those episodes' files
 *  (read from its list first), not the whole of it. */
/** `o` (a season's pack, from «Download season»): the files chosen when its list was read; else `hold` — when the list
 *  cannot be read first, it is added paused and the episodes' files taken the moment the engine knows them. */
export async function addFor(a: al.Anime, r: TorrentResult, ep: number, eps?: number[], o: { files?: number[]; hold?: boolean; /** Fetched ahead while an episode plays: its end said quietly (downloads/done.ts). */ ahead?: boolean } = {}): Promise<Task | null> {
  const source = r.url ? { url: r.url, ...(r.headers ? { headers: r.headers } : {}) } : { magnet: magnetOf(r) };
  const meta = { anilistId: a.id, title: a.title, episode: ep || undefined, batch: (!ep && !!eps) || undefined, cover: a.cover, provider: r.provider, hash: r.hash, fileIdx: r.fileIdx, ...(o.ahead ? { prefetched: true } : {}) } as Task['meta'];
  // (Through debrid: a cached episode as its one file from the service — src/downloads/viaDebrid.ts —; an uncached
  // torrent or a batch to the cloud as a whole, as before.)
  if (!r.url && getSettings().debridDefault && getSettings().addons.includes('debrid')) {
    if (r.hash && ep && !eps) { const D = await import('../downloads/viaDebrid'); const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta)).catch(() => undefined); const tk = await D.addViaDebrid({ infoHash: r.hash, fileIdx: r.fileIdx }, { hint: { season: null, episode: ep }, meta, dir }); if (tk) return tk; }
    const { sendToDebrid } = await import('../debrid/transfers'); await sendToDebrid(source, { meta }); return null;
  }
  const want = eps ?? (ep ? [ep] : []);
  let files: number[] | undefined = !r.url && o.files?.length ? o.files : !r.url && r.fileIdx !== undefined && want.length <= 1 ? [r.fileIdx] : undefined;
  // (A pack whose file list cannot be read now: never the whole of it in the meantime — added paused, see below.)
  const unread = !files && !r.url && !!o.hold && want.length > 0 && !(await import('../views/pickFiles').then((PF) => PF.torrentFiles(source)).catch(() => null));
  // (AN3) A batch: its files read once, each mapped to this show's episodes (a second season counted from the first
  // brought into this one, extras and other shows left out) — only the wanted episodes' files and their subtitles.
  if (!files && !unread && !r.url && want.length && (r.type === 'batch' || parseFilename(r.title).batch || !!eps)) files = (await batchFiles(a, source, want).catch(() => null)) ?? undefined;
  const S = await import('./epState'); const fe = await S.fileEpsForAdd(source, a).catch(() => undefined); if (fe && meta) meta.fileEps = fe; { const L = await import('../downloads/layoutRuntime'); const pp = await L.placePathsFor(source, a).catch(() => undefined); if (pp && meta) meta.placePaths = pp; }
  const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta));
  const tk = await getEngine().add({ source, name: r.url ? r.title : undefined, sequential: !!r.url, files, meta, ...(dir ? { dir } : {}), ...(unread ? { paused: true } : {}) });
  if (unread) { const SP = await import('./seasonPack'); const show = await SP.packShowOf(a); void SP.holdForFiles(getEngine(), tk.id, (fs) => SP.prioritiesForEps(fs, show, want)); }
  return tk;
}

/** A batch's files for some episodes by the episode index's own map (null: none found, or all of them — the whole is taken). */
export async function batchFiles(a: al.Anime, source: import('../engine/types').TaskSource, want: number[]): Promise<number[] | null> {
  const PF = await import('../views/pickFiles'); const fs = await PF.torrentFiles(source); if (!fs || fs.length <= 1) return null;
  const S = await import('./epState'); const { fileEpsOf } = await import('./epIndex'); const fe = fileEpsOf(fs, S.showRefOf(a, al.titlesOf(a)));
  const w = new Set(want); const vids = fs.filter((f) => (fe[String(f.index)] ?? []).some((n) => w.has(n))); if (!vids.length) return PF.smartFiles(source, want);
  const stems = vids.map((f) => (f.path.split('/').pop() ?? f.path).replace(/\.[^.]+$/, '').toLowerCase());
  const subs = fs.filter((f) => f.sub && stems.some((x) => (f.path.split('/').pop() ?? '').toLowerCase().startsWith(x)));
  const out = [...vids, ...subs].map((f) => f.index); return out.length < fs.length ? out : null;
}
/** Is a release a batch holding episodes `from`–`to`: a season pack (no number), or a range taking them all in — never
 *  one episode, whatever its batch flag says. */
export function batchHolds(r: TorrentResult, from: number, to: number): boolean {
  const p = parseFilename(r.title);
  return (p.batch || r.type === 'batch') && (p.episode === undefined || (p.episodeEnd !== undefined && p.episode <= from && p.episodeEnd >= to));
}
export interface RangeOptions { from: number; to: number; choices: Pick<AutoRule, 'resolution' | 'group' | 'dub' | 'require' | 'avoid'>; skipFillers: boolean; skipHave: boolean; preferBatch: boolean }
/** Episodes `from`–`to` fetched: a batch holding all of them when one fits and is preferred, else one release
 *  per episode; reports each episode as it is settled. */
export async function downloadRange(a: al.Anime, o: RangeOptions, onEach: (ep: number, state: 'added' | 'have' | 'filler' | 'none' | 'batch', title?: string) => void, stop: () => boolean): Promise<number> {
  // (AN3) What is had or coming, by the episode index — single downloads, batches' own files, the disk —: never fetched again.
  const have = o.skipHave ? await import('./epState').then((S) => S.haveEpisodes(a)).catch(() => new Set<number>()) : new Set<number>();
  const fillers = o.skipFillers ? await fillersOf(a).catch(() => new Set<number>()) : new Set<number>();
  let added = 0; const season = seasonOfShow(a); const nums = numbersOf(a);
  if (o.preferBatch && o.to - o.from >= 3) {
    const q = await buildQuery(a, 0); const all = await searchAll(q, () => undefined);
    const batch = rank(all.filter((r) => batchHolds(r, o.from, o.to)).filter((r) => pickFor([r], 0, { ...o.choices, season })), o.choices.resolution, undefined, { titles: nums.titles })[0];
    if (batch) { const eps: number[] = []; for (let ep = o.from; ep <= o.to; ep++) if (!have.has(ep) && !fillers.has(ep)) eps.push(ep); if (!eps.length) { for (let ep = o.from; ep <= o.to; ep++) onEach(ep, have.has(ep) ? 'have' : 'filler'); return 0; } await addFor(a, batch, 0, eps); for (let ep = o.from; ep <= o.to; ep++) onEach(ep, have.has(ep) ? 'have' : fillers.has(ep) ? 'filler' : 'batch', batch.title); return 1; }
  }
  for (let ep = o.from; ep <= o.to; ep++) {
    if (stop()) break;
    if (have.has(ep)) { onEach(ep, 'have'); continue; }
    if (fillers.has(ep)) { onEach(ep, 'filler'); continue; }
    try {
      const q = await buildQuery(a, ep); const rs = await searchAll(q, () => undefined);
      const best = pickFor(rs, ep, { ...o.choices, season, ...nums }) ?? pickFor(rs, ep, { ...o.choices, group: '', season, ...nums });
      if (best) { await addFor(a, best, ep); added++; onEach(ep, 'added', best.title); } else onEach(ep, 'none');
    } catch { onEach(ep, 'none'); }
  }
  return added;
}

/** The anime downloader's review: each episode's releases that fit, best first, before anything is added. «clear» when the
 *  best one is the only one, or a confirmed match well ahead of the next. */
export interface PlanItem { ep: number; state: 'pick' | 'have' | 'filler' | 'none'; options: TorrentResult[]; pick?: TorrentResult; clear: boolean }
export async function planRange(a: al.Anime, o: RangeOptions, onEach: (it: PlanItem) => void, stop: () => boolean): Promise<PlanItem[]> {
  const have = o.skipHave ? await import('./epState').then((S) => S.haveEpisodes(a)).catch(() => new Set<number>()) : new Set<number>();
  const fillers = o.skipFillers ? await fillersOf(a).catch(() => new Set<number>()) : new Set<number>();
  const out: PlanItem[] = []; const season = seasonOfShow(a); const nums = numbersOf(a);
  for (let ep = o.from; ep <= o.to && !stop(); ep++) {
    let it: PlanItem;
    if (have.has(ep)) it = { ep, state: 'have', options: [], clear: true };
    else if (fillers.has(ep)) it = { ep, state: 'filler', options: [], clear: true };
    else {
      const rs = await searchAll(await buildQuery(a, ep), () => undefined).catch(() => [] as TorrentResult[]);
      const fit = rank(rs.filter((r) => pickFor([r], ep, { ...o.choices, group: '', season, ...nums })), o.choices.resolution, undefined, { one: true, titles: nums.titles });
      const best = pickFor(rs, ep, { ...o.choices, season, ...nums }) ?? fit[0];
      const options = best ? [best, ...fit.filter((x) => x !== best)].slice(0, 8) : [];
      const second = options[1];
      it = { ep, state: best ? 'pick' : 'none', options, pick: best ?? undefined, clear: !!best && (options.length === 1 || (best.accuracy === 'high' && (!second || second.accuracy !== 'high' || best.seeders >= second.seeders * 3))) };
    }
    out.push(it); onEach(it);
  }
  return out;
}
/** A new episode fetched from the releases that fit (best first), as Harbor's auto-download picks
 *  (src/streams/autoDownload.ts): one cached on a debrid service as its one file first, then a torrent with seeders,
 *  files under 10 MB and samples never. */
export async function grab(a: al.Anime, fits: TorrentResult[], ep: number, o: { allowP2p?: boolean } = {}): Promise<boolean> {
  if (!fits.length) return false;
  const [{ fromRelease }, { resolveBestDownload }] = await Promise.all([import('../streams/parse'), import('../streams/autoDownload')]);
  const items = fits.map((r) => fromRelease(r, { id: r.provider, name: r.provider, kind: 'provider' }));
  // (The rule's own order kept — resolution, group, subtitle languages —, not the score's.)
  // (Cached only: the services asked whatever the «send to debrid» choice — there is no other way then.)
  const allowP2p = o.allowP2p !== false;
  const pick = await resolveBestDownload(items, { allowP2p, ordered: true, hint: { season: null, episode: ep }, ...(getSettings().debridDefault || !allowP2p ? {} : { services: [] }) }).catch(() => null);
  if (!pick) return false;
  const meta = { anilistId: a.id, title: a.title, episode: ep, cover: a.cover, provider: pick.stream.release.provider, hash: pick.stream.release.hash, fileIdx: pick.stream.release.fileIdx } as Task['meta'];
  if (pick.kind === 'debrid') { const dir = await import('../downloads/layoutRuntime').then((L) => L.dirForMeta(meta)).catch(() => undefined); await (await import('../downloads/viaDebrid')).addDebridLink(pick, { meta, dir }); return true; }
  for (const s of pick.kind === 'p2p' ? [pick.stream, ...pick.others] : [pick.stream]) if (await addFor(a, s.release, ep).then(() => true, () => false)) return true;
  return false;
}
/** The rules checked: every aired episode past the last one fetched is looked for and added. */
let checking = false;
/** The rules checked (or one): every aired episode past the cursor not had yet looked for and added, two at a time,
 *  within the run's 8 minutes; one not out yet does not hold back the next (Harbor's runner — src/downloads/autoState.ts);
 *  the status and stop rule kept on each rule. */
export async function checkRules(quiet = true, only?: number | ReadonlySet<string>): Promise<number> {
  if (checking) return 0; checking = true; AS.setRunning('anime', true); let n = 0;
  try {
    await AS.budgeted(async (signal) => {
      const limit = AS.createLimiter(AS.MAX_CONCURRENT);
      for (const r of rules().filter((x) => x.enabled && (!only || (typeof only === 'number' ? x.anilistId === only : only.has(String(x.anilistId)))))) {
        if (signal.aborted) break;
        AS.setChecking(`anime:${r.anilistId}`, true);
        try { n += await checkRule(r, limit, signal); } finally { AS.setChecking(`anime:${r.anilistId}`, false); }
      }
    });
  } finally { checking = false; AS.setRunning('anime', false); }
  if (!quiet && !n) toast(t('autoNothingNew'));
  return n;
}
const patchRule = (id: number, p: Partial<AutoRule>) => { const cur = ruleOf(id); if (cur) saveRule({ ...cur, ...p }); };
/** Looked at, with nothing to fetch: when, and when the next one airs (the manager shows it). */
export const noteRule = (id: number, nextAir: number | null): void => patchRule(id, { lastCheckedAt: Date.now(), at: Date.now(), nextAir });
async function checkRule(r: AutoRule, limit: ReturnType<typeof AS.createLimiter>, signal: AbortSignal): Promise<number> {
  let a: al.Anime; try { a = await al.media(r.anilistId); } catch { patchRule(r.anilistId, { lastCheckedAt: Date.now(), lastError: 'meta', at: Date.now() }); return 0; }
  const nowS = Date.now() / 1000;
  const aired = a.nextAiring ? a.nextAiring.episode - 1 : a.status === 'FINISHED' ? a.episodes ?? 0 : Math.max(0, ...(a.schedule ?? []).filter((x) => x.airingAt <= nowS).map((x) => x.episode));
  patchRule(r.anilistId, { lastCheckedAt: Date.now(), nextAir: a.nextAiring ? a.nextAiring.airingAt * 1000 : AS.nextUnaired((a.schedule ?? []).map((x) => x.airingAt * 1000)), stop: AS.anchorStop(r, null), at: Date.now() });
  const cur = ruleOf(r.anilistId) ?? r;
  if (aired < r.next || AS.limitReached(cur)) return 0;
  const have = await import('./epState').then((S) => S.haveEpisodes(a)).catch(() => new Set<number>());
  // (A delay after airing — the better releases take a few hours — kept when the airing time is known.)
  const due: { season: null; episode: number }[] = [];
  for (let ep = r.next; ep <= aired; ep++) { const airedAt = r.delayHours ? (a.schedule ?? []).find((x) => x.episode === ep)?.airingAt : undefined; if (airedAt && airedAt * 1000 + r.delayHours! * 3600e3 > Date.now()) break; due.push({ season: null, episode: ep }); }
  const eps = AS.eligible(r.anilistId, due, cur, (e) => have.has(e.episode));
  let attempted = 0, found = 0, n = 0; const season = seasonOfShow(a);
  await Promise.all(eps.map((e) => limit(async () => {
    const now = ruleOf(r.anilistId); if (!now?.enabled || signal.aborted || AS.limitReached(now)) return;
    const key = AS.grabKey(r.anilistId, null, e.episode); if (now.grabbedKeys?.includes(key)) return;
    attempted++;
    const q = await buildQuery(a, e.episode); const rs = await searchAll(q, () => undefined).catch(() => [] as TorrentResult[]);
    const got = await grab(a, fitsFor(rs, e.episode, { ...now, season, ...numbersOf(a) }), e.episode, { allowP2p: now.allowP2p }).catch(() => false); if (!got) return;   // (not out yet in the wanted form: tried again next time)
    found++; n++; const after = ruleOf(r.anilistId); if (after) saveRule(AS.recordGrab(after, key, AS.epLabel(e)));
    toast(t('autoAdded', { title: r.title, n: e.episode }));
  })));
  // (The cursor moves past the episodes had or fetched, up to the first one that was not.)
  const keys = new Set(ruleOf(r.anilistId)?.grabbedKeys ?? []); let next = r.next;
  for (const e of due) { if (have.has(e.episode) || keys.has(AS.grabKey(r.anilistId, null, e.episode))) next = e.episode + 1; else break; }
  patchRule(r.anilistId, { next, ...(attempted > 0 && found === 0 ? { lastError: 'none' as const } : found ? { lastError: null } : {}) });
  return n;
}
/** A rule was made or changed: the clock looks at the list again. */
export function startAuto(): void { void import('../check/clock').then((m) => m.poke()).catch(() => undefined); }

/* ---------- fillers (a filler-list site, as the anime downloader matches them) ---------- */
const FKEY = 'kt.anime.fillers';
type FCache = Record<number, { at: number; eps: number[] }>;
const strict = (s: string) => s.replace(/×/g, 'x').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
const loose = (s: string) => strict(s.replace(/\[[^\]]*\]|\([^)]*\)/g, ''));
let index: Promise<{ title: string; path: string }[]> | null = null;
const FILLER_MS = 10000;
/** The filler episodes of a show (none for a sequel season: the list counts from the show's first episode). */
export async function fillersOf(a: al.Anime): Promise<Set<number>> {
  let cache: FCache = {}; try { cache = JSON.parse(localStorage.getItem(FKEY) ?? '{}') as FCache; } catch { /* none */ }
  const had = cache[a.id]; if (had && Date.now() - had.at < 7 * 86400000) return new Set(had.eps);
  // The torrent-streaming app's list first (by AniList id, one small file for every show), then a filler-list site by title.
  try { const r = await request('https://raw.githubusercontent.com/ThaUnknown/filler-scrape/master/filler.json', { timeoutMs: FILLER_MS }); if (r.status === 200) { const j = JSON.parse(r.body) as Record<string, number[]>; const eps = j[String(a.id)]; if (eps?.length) { cache[a.id] = { at: Date.now(), eps }; try { localStorage.setItem(FKEY, JSON.stringify(cache)); } catch { /* full */ } return new Set(eps); } } } catch { /* the other list */ }
  const titles = al.titlesOf(a); if (titles.some((x) => (parseFilename(x).season ?? 1) > 1)) return new Set();
  index ??= (async () => { const r = await request('https://www.animefillerlist.com/shows', { timeoutMs: FILLER_MS }); if (r.status !== 200) throw new Error(`HTTP ${r.status}`); const doc = new DOMParser().parseFromString(r.body, 'text/html'); return Array.from(doc.querySelectorAll('#ShowList li a[href]')).map((x) => ({ title: (x.textContent ?? '').trim(), path: x.getAttribute('href') ?? '' })).filter((x) => x.title && x.path); })();
  const shows = await index.catch((e) => { index = null; throw e; });
  const keys = new Set(titles.map(loose)); const strictKeys = new Set(titles.map(strict));
  const cands = shows.filter((s) => keys.has(loose(s.title))).sort((x, y) => (strictKeys.has(strict(y.title)) ? 1 : 0) - (strictKeys.has(strict(x.title)) ? 1 : 0));
  const best = cands[0] ?? shows.map((s) => ({ s, sc: Math.max(...titles.map((x) => similar(x, s.title))) })).filter((x) => x.sc >= 0.9).sort((p, q) => q.sc - p.sc)[0]?.s;
  let eps: number[] = [];
  if (best) {
    const r = await request(new URL(best.path, 'https://www.animefillerlist.com/').href, { timeoutMs: FILLER_MS }); if (r.status !== 200 && r.status !== 404) throw new Error(`HTTP ${r.status}`);
    if (r.status === 200) { const doc = new DOMParser().parseFromString(r.body, 'text/html'); eps = Array.from(doc.querySelectorAll('table.EpisodeList tr.filler td.Number')).map((x) => Number((x.textContent ?? '').trim())).filter((n) => n > 0); }
    if (a.episodes && eps.length && Math.max(...eps) > a.episodes) eps = [];
  }
  cache[a.id] = { at: Date.now(), eps }; try { localStorage.setItem(FKEY, JSON.stringify(cache)); } catch { /* full */ }
  return new Set(eps);
}
