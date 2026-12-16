// Which subtitle the player turns on by itself (S1): the language the reader prefers first; within that language the
// file's own choice (its default flag), a styled (ASS) track over a plain one, the video's own over one found
// elsewhere when asked; forced/foreign-only tracks (signs only) never as the main subtitle; when no track is in a
// preferred language, the file's default. Whether subtitles start off for a show. Pure (tests/subpick.cjs).
import { normLang } from './langPrefs';

export interface SubCand {
  id: string; lang?: string; name?: string; title?: string;
  /** The file's default flag (or the source's «isDefault»). */ default?: boolean;
  /** The file's forced flag; a title saying «forced» counts too. */ forced?: boolean; foreignOnly?: boolean;
  /** ASS/SSA (styled) rather than plain text. */ styled?: boolean;
  /** Not the video's own (a search, a pack, a file added by hand). */ external?: boolean;
  /** Its number of lines, when known (none: never picked by itself). */ cues?: number;
  /** Taken when nothing else is: the video's only subtitle beside it. */ lastResort?: boolean;
}
/** A subtitle file has at least this many lines to be picked by itself (Harbor refuses fewer than two when it
 *  prepares a download; here a one-line file — a short, a test — is still a subtitle, an empty one is not). */
export const MIN_CUES = 1;
/** Words in a track's title that keep it from being picked by itself (shared with audio when that has a list). */
export const BLOCK_WORDS = ['commentary'];

const words = (c: SubCand) => `${c.title ?? ''} ${c.name ?? ''}`;
export const isForcedTrack = (c: SubCand): boolean => !!c.forced || /\bforced\b/i.test(words(c));
/** «Signs & Songs», «Signs», «S&S» by title (no flag): signs only, unless the title says it is the full dialogue too —
 *  behind a full track of its language, still taken when it is the language's only one. */
const SIGNS = /\bsigns?\b|\bsongs\b|\bS\s?&\s?S\b/i, FULL = /\bfull\b|\bdialog(?:ue)?s?\b|\bcomplete\b/i;
export const isSignsTrack = (c: SubCand): boolean => isForcedTrack(c) || (SIGNS.test(words(c)) && !FULL.test(words(c)));
const blocked = (c: SubCand, block: string[]) => { const w = words(c).toLowerCase(); return block.some((b) => b && w.includes(b)); };

/** How well `lang` fits the reader's order: (n − i)·2 for the i-th language, one less for the same base language
 *  under another region, −1 for none. */
export function langScore(lang: string | undefined, preferred: string[]): number {
  if (!preferred.length) return 0;
  const raw = String(lang ?? '').trim().toLowerCase(); const n = normLang(raw) ?? raw; if (!n) return -1;
  const region = raw.includes('-') || raw.includes('_') ? raw.replace(/_/g, '-') : '';
  let exact = -1, base = -1;
  for (let i = 0; i < preferred.length; i++) {
    const pr = String(preferred[i]).trim().toLowerCase().replace(/_/g, '-'); const pn = normLang(pr) ?? pr;
    const exactHit = pn === n && (!pr.includes('-') || pr === region);
    if (exact < 0 && exactHit) exact = i;
    if (base < 0 && pn === n) base = i;
  }
  if (exact >= 0) return (preferred.length - exact) * 2;
  if (base >= 0) return (preferred.length - base) * 2 - 1;
  return -1;
}
/** Whether a track may be turned on by itself as the main subtitle. */
export function autoSelectable(c: SubCand, block: string[] = BLOCK_WORDS): boolean {
  if (c.foreignOnly || blocked(c, block)) return false;
  if (isForcedTrack(c) && !c.default) return false;   // (signs only — unless the file itself wants it shown)
  return c.cues === undefined || c.cues >= MIN_CUES;
}
/** The track to turn on by itself, or null. */
export function pickSubtitle<T extends SubCand>(tracks: T[], preferred: string[], opts: { preferEmbedded?: boolean; block?: string[] } = {}): T | null {
  const ok = tracks.filter((c) => autoSelectable(c, opts.block));
  const inLang = ok.filter((c) => langScore(c.lang, preferred) >= 0);
  if (inLang.length) {
    return [...inLang].sort((a, b) =>
      langScore(b.lang, preferred) - langScore(a.lang, preferred)
      || (opts.preferEmbedded ? Number(!b.external) - Number(!a.external) : 0)
      // (A full track before a forced one even when the file flags the signs default: signs only when alone.)
      || Number(!isSignsTrack(b)) - Number(!isSignsTrack(a))
      || Number(!!b.default) - Number(!!a.default)
      || Number(!!b.styled) - Number(!!a.styled)
      || Number(!b.external) - Number(!a.external))[0];
  }
  // (None in a preferred language: the file's own default, else a lone subtitle beside it.)
  return ok.find((c) => c.default && !c.external) ?? ok.find((c) => c.default) ?? ok.find((c) => c.lastResort) ?? null;
}
/** The forced (signs) track to show when the audio is already in a language the reader reads. */
export function pickForced<T extends SubCand>(tracks: T[], preferred: string[]): T | null {
  return tracks.filter((c) => isSignsTrack(c) && !c.foreignOnly).sort((a, b) => langScore(b.lang, preferred) - langScore(a.lang, preferred))[0] ?? null;
}
/** The reader's order with the show's remembered language put first. */
export function langsFor(preferred: string[], showLang?: string): string[] {
  if (!showLang) return preferred; const n = normLang(showLang) ?? showLang;
  return [n, ...preferred.filter((l) => (normLang(l) ?? l) !== n)];
}
/** Whether subtitles start off: the show's own choice, else «Start with subtitles off». */
export function subsOffFor(show: { subsOff?: boolean } | null | undefined, startOff: boolean): boolean {
  if (show?.subsOff != null) return show.subsOff;
  return startOff;
}
/** What happens when a track arrives (or the list changes) while nothing was picked by hand: `pick` replaces the
 *  one on only when it differs and the one on was picked by itself — the video's own tracks (arriving one by one)
 *  always re-decide; one found elsewhere replaces an automatic pick only with «Upgrade» on. */
export function shouldSwitch(o: { userPicked: boolean; off: boolean; currentId: string | null; autoId: string | null; pickId: string | null; arrivedExternal: boolean; upgrade: boolean }): boolean {
  if (o.userPicked || o.off || !o.pickId || o.pickId === o.currentId) return false;
  if (o.currentId && o.currentId !== o.autoId) return false;   // (on, but not by the automatic pick)
  if (o.currentId && o.arrivedExternal && !o.upgrade) return false;
  return true;
}
