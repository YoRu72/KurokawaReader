// The favourite groups among an anime's releases: put ahead of the others where a favourite is as right as anything that can
// be had. A star is no reason for a release nobody seeds, another show's or a doubtful one, a whole batch when one episode
// is asked for, subtitles in a language the reader does not have, or another quality than the one he chose.
import { isPack, parseFilename, readFit, subFit } from '../anime/anitomy';
import { getSettings } from '../settings';
import { isBluRay } from '../streams/bluray';
import type { TorrentResult } from '../anime/providers';
import { placeOf } from './favourites';
import { favouritesFirst, rightest } from './groups';
import { groupsOfRelease, showNamed } from './ofTitle';

export interface AskedFor { /** One episode, not a season. */ one?: boolean; /** The show's own names. */ titles?: readonly string[]; /** What the subtitles must be where it can be had (by themselves: in a language he reads). */ also?: (r: TorrentResult) => boolean }
/** `rs`, best first, with the favourites that are right ahead, in the order of the list of favourites. */
export function favouritesAhead(rs: TorrentResult[], want: string, bd: boolean, o: AskedFor = {}): TorrentResult[] {
  const place = placeOf('anime'), at = (r: TorrentResult): number => place(groupsOfRelease(r)); if (!rs.some((r) => at(r) < Infinity)) return rs;
  let langs: string[] = []; try { langs = getSettings().subLangs ?? []; } catch { /* any */ }
  const sure = { high: 2, medium: 1, low: 0 }, most = Math.max(...rs.filter((r) => r.seeders > 0 || !rs.some((x) => x.seeders > 0)).map((r) => sure[r.accuracy]));
  // (What a source found by the show's names is as sure as one found by the episode's id, if it is called the same.)
  const names = [...(o.titles ?? []), ...rs.filter((r) => sure[r.accuracy] === most).map((r) => parseFilename(r.title).title)], called = showNamed(names), shows = showNamed(o.titles ?? []);
  const right = rightest(rs, (r) => r.seeders > 0, (r) => sure[r.accuracy] === most || (r.accuracy !== 'low' && called(r.title)), (r) => r.accuracy === 'high' || !o.titles?.length || shows(r.title),
    (r) => !o.one || !(r.type === 'batch' || isPack(parseFilename(r.title))), o.also ?? ((r) => subFit(r.title, langs) >= readFit(langs)), (r) => !bd || isBluRay(r.title), (r) => !want || !!r.resolution?.startsWith(want),
    // (One or two who share it may be gone before it is here.)
    (r) => r.seeders >= 3);
  return favouritesFirst(rs, at, (r) => right.has(r));
}
/** Of releases as good as the picked one, those that are as much a favourite. */
export function asFavoured(rs: readonly TorrentResult[], pick: TorrentResult): TorrentResult[] { const place = placeOf('anime'), at = (r: TorrentResult): number => place(groupsOfRelease(r)), n = at(pick); return rs.filter((r) => at(r) === n); }
