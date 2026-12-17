// Blu-ray releases, told by their names: the one detector the stream list, the anime release sheet, the torrent
// search, the season download and the scores all use (so the «BD» tag, the «Blu-ray» chip and «Blu-ray first» agree),
// and the stable «Blu-ray first» order. Pure: no settings, no interface strings.

/** The disc's own words, as whole tokens: «BD» (also «BD 1080p», «BD1080p», «BD-BOX», «BD25»), «BDRip», «BDMV»,
 *  «BDRemux», «BDISO», «BluRay» / «Blu-ray» / «Blu Ray» (also «BluRayRip», «BluRayRemux»), «BRRip», «ブルーレイ»,
 *  «蓝光» / «藍光», «블루레이». A token is cut by anything that is
 *  not an ASCII letter or digit (spaces, dots, dashes, underscores, brackets), so «[Abdul]», «BDSM» or «Cbd» do not
 *  count; nor a disc screener («BDSCR»). */
export const BLURAY_RX = /(?<![a-z0-9])(?:blu[\s._-]?ray(?:[\s._-]?(?:rip|remux))?|bd[\s._-]?(?:rip|remux|iso)|bdmv|br[\s._-]?rip|bd(?![\s._-]?scr))(?![a-z])|ブルーレイ|[蓝藍]光|블루레이/i;
/** «Remux» and «UHD» say Blu-ray unless the name also says web, television or DVD (a DVD remux). */
const DISC_LIKE = /(?<![a-z0-9])(?:remux|uhd)(?![a-z])/i;
const WEB_OR_TV = /(?<![a-z0-9])(?:web(?:[\s._-]?(?:dl|rip))?|hdtv(?:rip)?|webrip|webdl|dvd(?:rip)?)(?![a-z])/i;

/** Whether a release's name says it comes from a Blu-ray. */
export function isBluRay(title: string | undefined | null): boolean {
  const s = title ?? ''; if (!s) return false;
  return BLURAY_RX.test(s) || (DISC_LIKE.test(s) && !WEB_OR_TV.test(s));
}
/** The Blu-ray ones first, each side in the order it came in (a stable split, so it sits on top of any order). */
export function bluRayFirst<T>(items: T[], text: (x: T) => string | undefined): T[] {
  const yes: T[] = []; const no: T[] = []; for (const x of items) (isBluRay(text(x)) ? yes : no).push(x);
  return yes.length && no.length ? [...yes, ...no] : items;
}

/* ---------- the «Blu-ray» chip, kept for each place ---------- */
export type BdPlace = 'anime' | 'streams' | 'search';
const KEY = 'kt.bd.only';
const read = (): Partial<Record<BdPlace, boolean>> => { try { return (JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}) as Partial<Record<BdPlace, boolean>>; } catch { return {}; } };
/** Whether this place shows only Blu-ray releases (off until turned on there). */
export const bdOnly = (place: BdPlace): boolean => read()[place] === true;
export function setBdOnly(place: BdPlace, on: boolean): void { const all = read(); if (on) all[place] = true; else delete all[place]; try { localStorage.setItem(KEY, JSON.stringify(all)); } catch { /* full */ } }
