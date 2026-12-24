// Subtitles from every installed source at once (the Subtitles add-on's children, kind `subtitle-source`):
// each module exports `search(query, ctx)` and may export `resolve(result, query, ctx)` for a link that is
// only handed out on request. Results are normalised, deduplicated and ranked: the wanted languages in the
// user's order, then matching episode, then popularity. The manifest add-ons that serve subtitles (manifestSubs.ts)
// are asked beside them, each as a source of its own (`manifest:<id>`).
import { loadIndex, installed, moduleUrl, addonSettings, type AddonEntry } from '../addons';
import { addonFetch } from '../http';
import { watched, type SiteFault } from '../siteFault';
import { getSettings } from '../settings';
import { langRankOf, normLang } from '../player/langPrefs';
import type { TitleCard } from './lookup';

export interface SubQuery { /** (REX) The reader wants hearing-impaired (SDH) files: sources that can filter may. */ hi?: boolean; title: string; titles: string[]; year?: number; kind: 'anime' | 'movie' | 'series'; imdbId?: string; anilistId?: number; malId?: number; tvdbId?: number; anidbAid?: number; season?: number; episode?: number; /** An anime's own episode number (episode/season above follow tt-id when known). */ animeEpisode?: number; kitsuId?: number; /** The video's file name and size, when known. */ fileName?: string; videoSize?: number; /** The video's fingerprint (fileHash.ts), when known. */ videoHash?: string; languages: string[]; fetch: (u: string, i?: RequestInit) => Promise<Response> }
export interface SubResult { title: string; note?: string; language?: string; site: string; url?: string; page?: string; hi?: boolean; /** Only the parts in another language (signs, songs). */ forced?: boolean; partial?: boolean; ai?: boolean; downloads?: number; rating?: number; season?: number; episode?: number; archive?: 'zip' | 'rar' | '7z' | 'xz'; size?: number; resolve?: Record<string, unknown>; /** Made for this very file: its source says it was matched by the video's fingerprint. */ exact?: boolean; /** The film's or show's IMDb id, when the source says it. */ imdbId?: string; addon: string }
type Mod = { search(q: SubQuery, ctx: { settings: Record<string, unknown>; lang: string }): Promise<SubResult[]>; /** Asked by the fingerprint alone (`q.videoHash`), beside `search`; a source without it is not (exactFile.ts). */ byHash?(q: SubQuery, ctx: { settings: Record<string, unknown>; lang: string }): Promise<SubResult[]>; resolve?(r: SubResult, q: SubQuery, ctx: { settings: Record<string, unknown> }): Promise<{ url: string; name?: string }> };

const mods = new Map<string, Promise<Mod>>();
// (An add-on updated while the app runs: its module is loaded afresh next time — addons.ts says which.)
addEventListener('kt:addon-updated', (e) => { mods.delete(String((e as CustomEvent<string>).detail)); });
export async function load(id: string): Promise<Mod> {
  let m = mods.get(id);
  if (!m) { m = (async () => { const u = await moduleUrl(id); if (!u) throw new Error('not installed'); try { const mod = (await import(/* @vite-ignore */ u)) as { default?: Mod } & Mod; return mod.default ?? mod; } finally { URL.revokeObjectURL(u); } })(); mods.set(id, m); m.catch(() => mods.delete(id)); }
  return m;
}
export async function subtitleSources(): Promise<AddonEntry[]> {
  const ix = await loadIndex().catch(() => null);
  const own = ix ? ix.addons.filter((a) => a.kind === 'subtitle-source' && a.module && installed(a.id)) : [];
  const M = await import('./manifestSubs'); const more = await M.manifestSubSources().catch(() => []);
  return [...own, ...more.map((p): AddonEntry => ({ id: `${M.MANIFEST}${p.id}`, name: p.name, kind: 'subtitle-source', version: p.version, icon: p.icon }))];
}
async function searchOne(a: AddonEntry, q: SubQuery): Promise<SubResult[]> {
  const M = await import('./manifestSubs');
  if (a.id.startsWith(M.MANIFEST)) { const p = (await M.manifestSubSources()).find((x) => `${M.MANIFEST}${x.id}` === a.id); return p ? M.searchManifest(p, q) : []; }
  // (A module that says nothing of a check a site showed it: told here, by the app's own table.)
  const m = await load(a.id), w = watched(q.fetch);
  try { const rows = await m.search({ ...q, fetch: w.fetch }, { settings: addonSettings(a), lang: getSettings().subLangs[0] ?? 'en' }); const f = rows.length ? undefined : w.met(); if (f) throw f; return rows; }
  catch (e) { throw (e as SiteFault)?.code ? e : w.met() ?? e; }
}
/** (A list emptied by hand still searches — in English —: the sources ask once per language, and none would be asked.) */
export function queryFor(c: TitleCard, season: number | undefined, episode: number | undefined, languages: string[]): SubQuery {
  const mapped = c.kind === 'anime' && episode ? c.epMap?.[episode] : undefined;
  return { hi: getSettings().subHiFirst === true, title: c.title, titles: c.titles, year: c.year, kind: c.kind, imdbId: c.ids.imdb, anilistId: c.ids.anilist, malId: c.ids.mal, tvdbId: c.ids.tvdb, anidbAid: c.ids.anidb, kitsuId: c.ids.kitsu, season: mapped ? mapped.s : c.kind === 'series' ? season ?? 1 : season, episode: mapped ? mapped.e : episode, animeEpisode: c.kind === 'anime' ? episode : undefined, languages: languages.length ? languages : ['en'], fetch: addonFetch() as SubQuery['fetch'] };
}
const timeout = <T>(p: Promise<T>, ms: number, what: string) => Promise.race([p, new Promise<T>((_, rej) => setTimeout(() => rej(new Error(`${what}: timed out`)), ms))]);

/** Every source asked at once; each one's results (or error) reported as it answers. */
export async function searchSubtitles(q: SubQuery, onEach: (a: AddonEntry, res: SubResult[] | Error) => void, only?: (a: AddonEntry) => boolean): Promise<SubResult[]> {
  const srcs = (await subtitleSources()).filter((a) => !only || only(a)); const all: SubResult[] = []; const seen = new Set<string>();
  await Promise.all(srcs.map(async (a) => {
    try {
      const rows = await timeout(searchOne(a, q), 25000, a.name);
      const fresh: SubResult[] = [];
      for (const r of rows) { if (!r || !r.title) continue; const k = `${a.id}|${r.url ?? r.page ?? JSON.stringify(r.resolve ?? r.title)}`; if (seen.has(k)) continue; seen.add(k); const x = { ...r, addon: a.id, language: r.language?.toLowerCase().slice(0, 2) }; fresh.push(x); all.push(x); }
      onEach(a, fresh);
    } catch (e) { onEach(a, e as Error); }
  }));
  return all;
}
/** The direct link of a result (asked of the source when it only hands them out on request). */
export async function resolveLink(r: SubResult, q: SubQuery): Promise<{ url: string; name?: string }> {
  if (r.url) return { url: r.url };
  const ix = await loadIndex(); const a = ix.addons.find((x) => x.id === r.addon); if (!a) throw new Error(r.site);
  const m = await load(a.id); if (!m.resolve) throw new Error(`${r.site}: no link`);
  return m.resolve(r, q, { settings: addonSettings(a) });
}

/* ---------- the player's search: ranked like a pack's files (../player/subMatch) ---------- */
export interface RankedSub { r: SubResult; score: number; /** a season's (or a range's) archive */ pack: boolean; /** in a language the user did not ask for */ otherLang: boolean; applied: boolean; format?: string }
const APPLIED = 'kt.subApplied';
const appliedKey = (show: string, season: number | undefined, episode: number | undefined) => `${show}|${season ?? ''}|${episode ?? ''}`;
export const resultId = (r: SubResult) => `${r.addon}|${r.url ?? r.page ?? JSON.stringify(r.resolve ?? r.title)}`;
/** The result applied for an episode, kept (the newest 300). */
export function rememberApplied(show: string, season: number | undefined, episode: number | undefined, r: SubResult): void {
  try { const all = JSON.parse(localStorage.getItem(APPLIED) ?? '{}') as Record<string, { id: string; at: number }>; all[appliedKey(show, season, episode)] = { id: resultId(r), at: Date.now() }; const keep = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, 300); localStorage.setItem(APPLIED, JSON.stringify(Object.fromEntries(keep))); } catch { /* full */ }
}
export function appliedFor(show: string, season: number | undefined, episode: number | undefined): string | undefined { try { return (JSON.parse(localStorage.getItem(APPLIED) ?? '{}') as Record<string, { id: string }>)[appliedKey(show, season, episode)]?.id; } catch { return undefined; } }
/** Results ranked for the episode being watched: the one applied before first; packs of several files (of this season,
 *  holding this episode as far as their names say), then this episode's own, then others; the user's languages in order (others last, marked); the video's own group; .ass before .srt; then
 *  popularity. Duplicates (the same name and language from two sources) kept once. One made for this very
 *  file goes above the others of its language (exactFirst). */
export async function rankForEpisode(rs: SubResult[], o: { langs: string[]; episode?: number; season?: number; videoName?: string; applied?: string; /** SDH first (else after the others); the setting when absent. */ hi?: boolean;
  /** One file wanted at once, picked by itself (./auto.ts): this episode's own before a pack. */ single?: boolean }): Promise<RankedSub[]> {
  const M = await import('../player/subMatch'); const vg = o.videoName ? M.groupOf(o.videoName) : undefined;
  const first = new Set<RankedSub>(); const langOf = new Map<RankedSub, { code: string; rank: number }>(); const seen = new Map<string, RankedSub>(); const out: RankedSub[] = []; const wantHi = o.hi ?? getSettings().subHiFirst === true;
  for (const r of rs) {
    const read = M.subEpisode(`${r.title}${/\.(srt|ass|ssa|vtt)$/i.test(r.title) ? '' : '.srt'}`); const ep = r.episode ?? (read.batch ? undefined : read.episode);
    const pack = !r.exact && (read.batch || (!!r.archive && r.episode === undefined && (o.episode === undefined || ep === undefined)));
    const lang = normLang(r.language) ?? r.language ?? M.langOfName(r.title); const li0 = lang ? langRankOf(lang, o.langs) : 999; const li = li0 >= 999 ? -1 : li0; const otherLang = !!lang && li < 0 && o.langs.length > 0;
    const format = /\bass\b|\.ass$|\.ssa$/i.test(r.title) ? 'ASS' : /\bvtt\b|\.vtt$/i.test(r.title) ? 'VTT' : /\bsrt\b|\.srt$/i.test(r.title) ? 'SRT' : undefined;
    const applied = !!o.applied && resultId(r) === o.applied;
    let sc = applied ? 1000 : 0;
    if (o.episode !== undefined) sc += pack ? 50 : ep === o.episode ? 100 : ep === undefined ? 20 : -50;
    if (o.season !== undefined && r.season !== undefined && r.season !== o.season) sc -= 40;
    sc += li >= 0 ? 40 - 10 * li : otherLang ? -30 : 0;
    const g = M.groupOf(r.title); if (g && vg && g === vg) sc += 10;
    // (REX «Hearing-impaired friendly»: SDH files first when asked for, else after the others — a small nudge, below the episode and language.)
    if (r.hi !== undefined) sc += r.hi === wantHi ? 4 : -4;
    if (format === 'ASS') sc += 3; if (r.partial) sc -= 20; if (r.ai) sc -= 5; sc += Math.min(9, Math.log10((r.downloads ?? 0) + 1) * 2);
    const x: RankedSub = { r, score: sc, pack, otherLang, applied, format }; langOf.set(x, { code: lang ?? '', rank: li0 });
    if (applied || (pack && !o.single && !(o.season !== undefined && (r.season ?? read.season ?? o.season) !== o.season) && !(o.episode !== undefined && read.episode !== undefined && read.end !== undefined && (o.episode < read.episode || o.episode > read.end)))) first.add(x);
    const dk = `${r.title.toLowerCase().replace(/\s+/g, ' ').trim()}|${lang ?? ''}|${r.archive ?? ''}`; const was = seen.get(dk);
    if (was) { if (r.exact === was.r.exact ? x.score > was.score : r.exact) { out[out.indexOf(was)] = x; seen.set(dk, x); } continue; }
    seen.set(dk, x); out.push(x);
  }
  return exactFirst(out.sort((a, b) => Number(b.applied) - Number(a.applied) || Number(a.otherLang) - Number(b.otherLang) || Number(first.has(b)) - Number(first.has(a)) || b.score - a.score), (x) => langOf.get(x)!);
}
/** The ones made for this very file before the others of their language, but behind every one of a language the reader
 *  puts first (not behind another episode's: `score` 0 or less). A signs-only one after a whole one. */
export function exactFirst<T extends { r: SubResult; score: number }>(ranked: T[], langOf: (x: T) => { code: string; rank: number }): T[] {
  if (!ranked.some((x) => x.r.exact)) return ranked;
  const out = new Set<T>(); const open = new Set<string>(); const part = (x: T) => Number(!!x.r.forced || !!x.r.partial);
  const put = (x: T) => {
    const l = langOf(x); const mine = open.has(l.code) ? [] : ranked.filter((y) => y.r.exact && langOf(y).code === l.code); open.add(l.code);
    if (mine.length) { for (const y of ranked) if (y.score > 0 && langOf(y).rank < l.rank) put(y); for (const y of mine.sort((a, b) => part(a) - part(b))) out.add(y); }
    out.add(x);
  };
  ranked.forEach(put); return [...out];
}
