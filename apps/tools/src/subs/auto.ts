// «Find subtitles automatically» (off until the user turns it on): when an episode opens with no subtitle of its own
// in the user's languages and none from the show's pack, the installed subtitle sources (whatever add-ons of kind
// `subtitle-source` are installed, less those switched off for this) are asked in the background, the results ranked
// as the player's search ranks them (./search rankForEpisode: this episode, the languages in the user's order, the
// video's group, the kind) and the best applied only when it is confident: this very episode, not a partial one, in
// one of the user's languages (unless «Only my languages» is off) — a season's archive goes through the pack matcher
// (../player/subMatch rankFiles) and counts only when that is no guess. Two close ones of the same language: their
// cue spans against the video's length decide. The language order is honoured: a later language only when no earlier
// one has a confident match. On a phone, «Wi-Fi only» (on unless turned off) waits for a connection that is not
// metered. The one made for this very file (./exactFile, asked by the video's fingerprint beside the search) comes
// before any other of its language. Loaded only when the switch is on.
import { getSettings } from '../settings';
import { langRankOf } from '../player/langPrefs';
import { getPrefs } from '../player/prefs';
import { nativePlatform } from '../native';
import type { SubQuery, SubResult, RankedSub } from './search';

/** The score a result must reach (this episode, 100, and a language on the list, 20 or more). */
export const AUTO_FLOOR = 120;
/** How long the answers to the fingerprint are waited for once the search by title is done. */
const EXACT_WAIT_MS = 6000;
/** (A film, or a file with no episode number: no episode part in its score — rankForEpisode — nor in the floor.) */
const NO_EPISODE = 100;
// (Any installed source counts — the Subtitles add-on's, or a manifest add-on that serves subtitles —; with none, the
// player says so once and offers them.)
export const autoOn = (): boolean => !!getPrefs().autoSubs;
/** A phone on a metered (or mobile) connection with «Wi-Fi only» on: not now. */
export async function networkAllows(): Promise<boolean> {
  if (nativePlatform() !== 'android' || getSettings().subAutoWifi === false) return true;
  const { metered } = await import('../liveUpdates'); const c = (navigator as unknown as { connection?: { type?: string } }).connection;
  return !metered() && c?.type !== 'cellular';
}
export interface AutoFile { name: string; bytes: Uint8Array }
export interface AutoResult { applied?: { r: SubResult; file: AutoFile; files: AutoFile[] }; cands: RankedSub[]; /** Each failed source said in plain words. */ errors: string[]; failed: { a: import('../addons').AddonEntry; e: Error }[]; sources: number; query?: SubQuery }
export interface AutoAsk { title: string; /** The file's year (a film's). */ year?: number; anilistId?: number; imdbId?: string; season?: number; episode?: number; videoName?: string; /** The stream's own size (its add-on's hint), for the sources that match by it. */ videoSize?: number; duration?: number; /** The video itself, for its fingerprint. */ file?: import('./fileHash').HashFile; stop: () => boolean }

/** One background search for the episode; never throws (errors are in the result). */
export async function autoFind(o: AutoAsk): Promise<AutoResult> {
  const out: AutoResult = { cands: [], errors: [], failed: [], sources: 0 };
  try {
    const S = await import('./search'); const { lookup, enrich, bestCard, fileTitle } = await import('./lookup');
    const off = new Set(getSettings().subAutoOff ?? []); const only = (a: { id: string }) => !off.has(a.id);
    const srcs = (await S.subtitleSources()).filter(only); out.sources = srcs.length; if (!srcs.length || o.stop()) return out;
    // (The video's fingerprint read meanwhile.)
    const hash = o.file ? import('./fileHash').then((H) => H.fileHash(o.file!)) : null;
    const words = fileTitle(o.title, o.year);
    const cards = o.anilistId ? await lookup(`anilist:${o.anilistId}`) : o.imdbId ? await lookup(o.imdbId) : await lookup(words); if (o.stop()) return out;
    const card = bestCard(cards, words, { season: o.season, episode: o.episode, year: o.year }); if (!card) return out;
    const c = await enrich(card); if (o.stop()) return out;
    const langs = getSettings().subLangs; let query = S.queryFor(c, o.season, o.episode, langs); if (o.videoName) query.fileName = o.videoName; if (o.videoSize) query.videoSize = o.videoSize;
    const X = hash ? await import('./exactFile') : null; if (X) query = X.withKnown(query, o.file); out.query = query;
    let exact: SubResult[] = []; const asked = X && hash ? X.searchExact(query, hash, (rs) => { exact = exact.concat(rs); }, only) : null;
    const { plainWhy } = await import('./why');
    let found = await S.searchSubtitles(query, (a, res) => { if (res instanceof Error) { out.errors.push(plainWhy(res, a.name)); out.failed.push({ a, e: res }); } }, only);
    if (asked && !o.stop()) await Promise.race([asked, new Promise((ok) => setTimeout(ok, EXACT_WAIT_MS))]);
    if (o.stop()) return out; if (X && exact.length) found = X.mergeExact(found, exact);
    out.cands = await S.rankForEpisode(found, { langs, episode: o.episode, season: o.season, videoName: o.videoName, single: true });
    out.applied = await choose(out.cands, query, o, langs);
  } catch (e) { out.errors.push(String((e as Error)?.message ?? e)); }
  return out;
}
/** A file whose last line falls far from the video's end is another cut's, or another work's. */
function offLength(M: typeof import('../player/subMatch'), f: AutoFile, duration?: number): boolean {
  const sp = duration ? M.cueSpan(new TextDecoder().decode(f.bytes)) : null; return !!sp && !!duration && (sp.last - duration > Math.max(120, duration * 0.1) || sp.last < duration * 0.6);
}
const langOf = (x: RankedSub, M: typeof import('../player/subMatch')) => x.r.language ?? M.langOfName(x.r.title);
export async function choose(cands: RankedSub[], query: SubQuery, o: AutoAsk, langs: string[]): Promise<AutoResult['applied']> {
  const M = await import('../player/subMatch'); const { fetchResult } = await import('./findSheet');
  const mine = getSettings().subAutoOnly !== false;
  const li = (x: RankedSub) => { const i = langRankOf(langOf(x, M), langs); return i >= 999 ? (mine ? -1 : langs.length) : i; };
  // (Each language in the user's order; the next only when this one has nothing confident.)
  const order = [...new Set(cands.map(li).filter((i) => i >= 0))].sort((a, b) => a - b);
  for (const L of order) {
    // (Made for this very file: no score asked of it — its own cue times still have to fit the video's length.)
    const tried = new Set<RankedSub>();
    for (const x of cands.filter((y) => li(y) === L && y.r.exact && !y.r.partial && !y.r.forced && !y.r.ai).slice(0, 2)) {
      if (o.stop()) return undefined; tried.add(x);
      let files: AutoFile[]; try { files = await fetchResult(x.r, query); } catch { continue; }
      if (files.length && !offLength(M, files[0], o.duration)) return { r: x.r, file: files[0], files };
    }
    const sure = cands.filter((x) => li(x) === L && !tried.has(x) && !(x.r.exact && x.r.forced) && !x.pack && !x.r.partial && (o.episode === undefined || (x.r.episode ?? M.subEpisode(`${x.r.title}.srt`).episode) === o.episode) && x.score >= AUTO_FLOOR - (o.episode === undefined ? NO_EPISODE : 0) - (L >= langs.length ? 60 : 0)).sort((a, b) => b.score - a.score);
    if (sure.length) {
      const close = sure.filter((x) => x.score >= sure[0].score - 5).slice(0, 2); let best: AutoResult['applied'];
      for (const x of close) {
        if (o.stop()) return undefined;
        let files: AutoFile[]; try { files = await fetchResult(x.r, query); } catch { continue; } if (!files.length) continue;
        const f = files[0];
        if (close.length > 1 && offLength(M, f, o.duration)) { best ??= undefined; continue; }
        best = { r: x.r, file: f, files }; break;
      }
      if (best) return best;
    }
    // (A season's archive in this language: its files matched like a pack's; only a match that is no guess.)
    if (o.episode !== undefined) for (const x of cands.filter((y) => li(y) === L && y.pack).slice(0, 2)) {
      if (o.stop()) return undefined;
      let files: AutoFile[]; try { files = await fetchResult(x.r, query); } catch { continue; }
      const ranked = M.rankFiles(files.map((f) => ({ path: f.name })), { episode: o.episode, season: o.season, langs, videoName: o.videoName });
      const top = ranked[0]; if (top && !top.guess) { const f = files.find((g) => g.name === top.file.path)!; return { r: x.r, file: f, files }; }
    }
  }
  return undefined;
}
