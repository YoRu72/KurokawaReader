// A font found on no source, drawn in the nearest one there is: the asked name's look (kind.ts) compared with the
// fonts on the device — each read once and its look kept — and with well-known open fonts (openFaces.ts), fetched as
// any font is. Taken by itself only when the name says enough (its kind, its weight) and the nearest font is clearly
// nearer than the face missing fonts are drawn in; otherwise only offered. Never silently: the row says «replaced by».
// The engine (index.ts) hands in how to fetch; tests hand in everything (Tools' tests/fontnetchoice.cjs).
import { covers } from './fetcher';
import { handOf, lookOfFile, lookOfName, nearness, tellsLook, type Hand, type Look } from './kind';
import { nearestOpen, openLook } from './openFaces';
import { isBlocked, normFamily } from './normalise';
import { twinOf } from './twins';

/** A font of the device: its names, where it is, its bytes when asked. */
export interface HereFont { family: string; names: string[]; ref: string; size?: number; computer?: boolean; read(): Promise<Uint8Array | null> }
/** One offered for a name: on the device already (`ref`), or an open font to fetch by `ask`. */
export interface LikeOffer { family: string; ask: string; look: Look; score: number; here: boolean; ref?: string; computer?: boolean; /** Made to the same widths: a line keeps its length. */ same?: boolean }
/** What the user said of a name, and the look-alike kept for it (each app's own keeping). */
export interface LikeWord {
  likeFor(asked: string): { family: string } | null | undefined; setLike(asked: string, family: string | null): unknown;
  refusalsOf(asked: string): { name?: string }[]; refuserOf(asked: string): ((b: Uint8Array) => boolean) | null | undefined;
}
const NONE: LikeWord = { likeFor: () => null, setLike: () => undefined, refusalsOf: () => [], refuserOf: () => null };
export interface LikeDeps {
  word?: LikeWord;
  here(): Promise<HereFont[]>;
  /** An open font fetched under the name given, and whether it is here now (null: it was already). */
  fetch(ask: string): Promise<boolean | null>;
  /** The face a missing font's lines are drawn in, by its name. */
  main(arabic: boolean): Promise<string>;
}
/** Read at most this many of the device's fonts for one name (those whose names promise most). */
const READ = 14;
/** Taken by itself from this near, and only when nearer than the usual face by this much. */
const TAKE = 0.8; const GAIN = 0.08;

const looks = new Map<string, Look | null>();
/** A device font's look, read once (`null`: it lacks the letters, or cannot be read). */
async function lookHere(f: HereFont, subsets?: string[]): Promise<Look | null> {
  const k = `${f.ref}\n${f.size ?? ''}\n${(subsets ?? []).join()}`; const had = looks.get(k); if (had !== undefined) return had;
  const b = await f.read().catch(() => null); const l = b && covers(b, subsets) ? { ...lookOfFile(b, f.family), ...(openLook(f.family) ? { ...openLook(f.family)!.look, weight: lookOfFile(b).weight } : {}) } : null;
  if (looks.size > 600) looks.clear(); looks.set(k, l); return l;
}
export interface LikeCtx { subsets?: string[]; ar?: boolean | null }
/** The fonts nearest a name's look, nearest first: the device's and the open ones, each family once. */
export async function offersFor(asked: string, c: LikeCtx, d: LikeDeps, max = 8): Promise<{ hand: Hand; asked: Look; list: LikeOffer[] }> {
  const { refusalsOf, refuserOf } = d.word ?? NONE; const hand = handOf(c.subsets, c.ar); const want = lookOfName(asked, hand); const no = new Set(refusalsOf(asked).flatMap((x) => (x.name ? [normFamily(x.name)] : []))); const refuser = refuserOf(asked);
  const ok = (family: string): boolean => !isBlocked(family) && normFamily(family) !== normFamily(asked) && !no.has(normFamily(family));
  const need = c.subsets ?? (hand === 'arabic' ? ['arabic'] : undefined);
  const guess = (f: HereFont): number => { const o = openLook(f.family); return nearness(want, o ? o.look : lookOfName(f.names[0] ?? f.family, hand), hand); };
  const mine = (await d.here().catch(() => [])).filter((f) => !f.names.some(isBlocked) && ok(f.family)).map((f) => ({ f, g: guess(f) })).sort((a, b) => b.g - a.g).slice(0, READ);
  const list: LikeOffer[] = [];
  for (const { f } of mine) { const l = await lookHere(f, need); if (!l || (refuser && refuser((await f.read().catch(() => null)) ?? new Uint8Array()))) continue; list.push({ family: f.family, ask: f.family, look: l, score: nearness(want, l, hand), here: true, ref: f.ref, ...(f.computer ? { computer: true } : {}) }); }
  const twin = hand === 'latin' ? twinOf(asked) : null; if (twin && ok(twin)) list.push({ family: twin, ask: twin, look: { ...want }, score: 1.1, here: false, same: true });
  for (const o of nearestOpen(want, hand, c.subsets, 6, asked)) if (ok(o.family)) list.push({ ...o, here: false });
  // (Each family once — the nearest of its faces —; one that is here before one as near to fetch.)
  const seen = new Set<string>(); const out = list.sort((a, b) => b.score + (b.here ? 0.06 : 0) - a.score - (a.here ? 0.06 : 0)).filter((x) => { const k = normFamily(x.family); if (seen.has(k)) return false; seen.add(k); return true; });
  return { hand, asked: want, list: out.slice(0, max) };
}
/**
 * The look-alike drawn for a name found nowhere: the one already kept for it, else the nearest one worth it (fetched
 * when it is not here). Null: nothing is clearly nearer than the usual face, or the name says too little.
 */
export async function takeLike(asked: string, c: LikeCtx, d: LikeDeps): Promise<{ family: string; fresh: boolean } | null> {
  const { likeFor, setLike } = d.word ?? NONE; const had = likeFor(asked); if (had) { const k = normFamily(had.family); if ((await d.here().catch(() => [])).some((f) => normFamily(f.family) === k || f.names.some((n) => normFamily(n) === k))) return { family: had.family, fresh: false }; setLike(asked, null); }
  const hand = handOf(c.subsets, c.ar); const want = lookOfName(asked, hand); if (!tellsLook(want, hand) && !(hand === 'latin' && twinOf(asked))) return null;
  const main = await d.main(hand === 'arabic').catch(() => ''); const usual = main ? nearness(want, lookOfName(main, hand), hand) : 0;
  const { list } = await offersFor(asked, c, d); let tries = 0;
  for (const o of list) {
    if (o.computer || o.score < TAKE || o.score < usual + GAIN || normFamily(o.family) === normFamily(main)) continue;
    let fresh: boolean | null = false; if (!o.here) { if (tries++ >= 2) break; fresh = await d.fetch(o.ask).catch(() => false); if (fresh === false) continue; }
    setLike(asked, o.ask); return { family: o.ask, fresh: true };
  }
  return null;
}
/** (Tests) The looks read forgotten. */
export const _forgetLooks = (): void => looks.clear();
