// The subtitle made for this very file: the installed sources asked by the video's fingerprint (fileHash.ts), beside
// the search by title and never in its way — its answers are merged into what that found when they come. Only an answer
// that says it was matched by the fingerprint is marked `exact`; one that names another show, film or episode is a
// wrong link in the site's own list and is left out. An add-on of the anime section gets the fingerprint as its
// protocol's `videoHash` (asked once more when the search left before it was known); its answers do not say what they
// were matched by, so none of them is marked. A source that fails here is quiet: the search by title says so already.
// After Harbor's src/lib/subtitles/autosync/opensubtitles.ts and sub-source-podnapisi.ts (MIT, see NOTICE.md).
import { addonSettings, type AddonEntry } from '../addons';
import { getSettings } from '../settings';
import { load, resultId, subtitleSources, type SubQuery, type SubResult } from './search';
import { knownHash, type FileHash, type HashFile } from './fileHash';

const SOURCE_MS = 12000;
const digits = (id?: string): string => (id ?? '').replace(/\D/g, '').replace(/^0+/, '');
/** Whether an answer to the fingerprint names another work than the one playing (its IMDb id; a film for an episode, a
 *  series' other episode — an anime's numbers differ from site to site, so they prove nothing). */
export function otherWork(r: SubResult, q: SubQuery): boolean {
  const a = digits(r.imdbId), b = digits(q.imdbId); if (a && b && a !== b) return true;
  if (q.kind === 'movie') return !!r.episode;
  return q.kind === 'series' && ((!!r.episode && q.episode !== undefined && r.episode !== q.episode) || (!!r.season && q.season !== undefined && r.season !== q.season));
}
/** The answers put into what the search found: the same file marked in its place, a new one added. */
export function mergeExact(found: SubResult[], more: SubResult[]): SubResult[] {
  const at = new Map(found.map((r, i) => [resultId(r), i])); const out = [...found];
  for (const r of more) { const i = at.get(resultId(r)); if (i === undefined) { at.set(resultId(r), out.length); out.push(r); } else if (r.exact) out[i] = { ...out[i], exact: true }; }
  return out;
}
/** The query of the search by title told the fingerprint, when it is known by then. */
export function withKnown(q: SubQuery, f?: HashFile): SubQuery { const k = f ? knownHash(f) : null; return k ? { ...q, videoHash: k.hash, videoSize: k.size ?? q.videoSize } : q; }

/** Every source that can asked by the fingerprint, each one's answers told as they come. Never throws. */
export async function searchExact(q: SubQuery, hash: Promise<FileHash | null>, onRows: (rows: SubResult[]) => void, only?: (a: AddonEntry) => boolean): Promise<void> {
  const k = await hash.catch(() => null); if (!k) return;
  const asked = { ...q, videoHash: k.hash, videoSize: k.size ?? q.videoSize }; const M = await import('./manifestSubs');
  const one = async (a: AddonEntry): Promise<SubResult[]> => {
    if (a.id.startsWith(M.MANIFEST)) { const p = q.videoHash ? undefined : (await M.manifestSubSources()).find((x) => `${M.MANIFEST}${x.id}` === a.id); return p ? M.searchManifest(p, asked) : []; }
    const m = await load(a.id); return m.byHash ? m.byHash(asked, { settings: addonSettings(a), lang: getSettings().subLangs[0] ?? 'en' }) : [];
  };
  await Promise.all((await subtitleSources().catch(() => [])).filter((a) => !only || only(a)).map(async (a) => {
    let tm = 0; const late = new Promise<SubResult[]>((ok) => { tm = window.setTimeout(() => ok([]), SOURCE_MS); });
    const rows = await Promise.race([one(a).catch(() => [] as SubResult[]), late]).finally(() => clearTimeout(tm));
    const mine = (rows ?? []).filter((r) => r?.title && !(r.exact && otherWork(r, q))).map((r): SubResult => ({ ...r, exact: r.exact === true && !a.id.startsWith(M.MANIFEST) ? true : undefined, addon: a.id, language: r.language?.toLowerCase().slice(0, 2) }));
    if (mine.length) onRows(mine);
  }));
}
