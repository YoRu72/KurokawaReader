// The user's own word on a font: «for AF_El Khobar use this one» — a font found online, one on the device, a look-alike
// — or «leave it» (no search, no other font: the lines in the usual face), and «not this one» for a font the app took
// by itself (the next best is taken, that one never again for this name). Kept with the player's settings, so a backup
// has them, and applied where every drawer of subtitles gets its fonts (fontSources.ts): the page, mpv, saved frames
// and clips. The fonts the app itself draws in the place of missing ones (like.ts) are kept apart, outside backups:
// the real font is still searched for, and takes its place back. Tested alone (tests/fontnetchoice.cjs).
import { normName, resolveFonts, type FontFile, type FontPick, type FontReport } from '../fontResolve';
import { faceKey, faceMark, sameMark } from '../../../../../shared/font-ts/sfnt';
import { isBlocked } from '../../../../../shared/font-ts/normalise';

const KEY = 'kt.sub.fontChoices'; const NOT = 'kt.sub.fontNot'; const LIKE = 'kt.cache.fontLike';
/** `family`: the font drawn (a name it has itself); `computer`: it is one of the computer's own; `source`: where it was
 *  fetched from. */
export interface FontChoice { asked: string; use: 'font' | 'leave'; family?: string; computer?: boolean; source?: string; at: number }
/** A font never again taken for a name: its outlines' mark, its letters' measures and, for a file the app did not put
 *  there, its reference. */
export interface Refusal { key: string; mark: number[]; name?: string; ref?: string; at: number }
/** A look-alike drawn by the app itself. */
export interface Like { asked: string; family: string; at: number }

/* ---------- kept ---------- */
type Store<T> = Record<string, T>;
const memo = new Map<string, { raw: string | null; v: Store<unknown> }>();
function read<T>(key: string): Store<T> {
  let raw: string | null = null; try { raw = localStorage.getItem(key); } catch { /* none here */ } const had = memo.get(key); if (had && had.raw === raw) return had.v as Store<T>;
  let v: Store<T> = {}; try { const j: unknown = raw ? JSON.parse(raw) : {}; if (j && typeof j === 'object' && !Array.isArray(j)) v = j as Store<T>; } catch { /* spoilt: none */ } memo.set(key, { raw, v }); return v;
}
function write<T>(key: string, v: Store<T>): void { memo.delete(key); try { if (Object.keys(v).length) localStorage.setItem(key, JSON.stringify(v)); else localStorage.removeItem(key); } catch { /* full */ } }
const good = (c: FontChoice | undefined): c is FontChoice => !!c && typeof c.asked === 'string' && (c.use === 'leave' || (c.use === 'font' && !!c.family && !isBlocked(c.family)));

/** The choice for a name, as a subtitle writes it. */
export const choiceFor = (asked: string): FontChoice | undefined => { const c = read<FontChoice>(KEY)[normName(asked)]; return good(c) ? c : undefined; };
/** Every choice, newest first. */
export const listChoices = (): FontChoice[] => Object.values(read<FontChoice>(KEY)).filter(good).sort((a, b) => (b.at ?? 0) - (a.at ?? 0));
/** Families chosen for some name: never removed from the cache to make room. */
export const isChosen = (family: string): boolean => { const k = normName(family); return listChoices().some((c) => c.use === 'font' && normName(c.family!) === k); };
export const refusalsOf = (asked: string): Refusal[] => (read<{ not: Refusal[] }>(NOT)[normName(asked)]?.not ?? []).filter((x) => typeof x?.key === 'string');
/** Every name with fonts refused for it. */
export const listRefusals = (): { asked: string; not: Refusal[] }[] => Object.values(read<{ asked: string; not: Refusal[] }>(NOT)).filter((x) => x?.asked && x.not?.length);
/** The test a file must not pass to be taken for a name (null: nothing was refused — the bytes are then not read). */
export function refuserOf(asked: string): ((b: Uint8Array) => boolean) | null {
  const no = refusalsOf(asked); if (!no.length) return null; return (b) => { const k = faceKey(b); if (k && no.some((x) => x.key === k)) return true; const m = faceMark(b); return no.some((x) => sameMark(x.mark ?? [], m)); };
}
export const likeFor = (asked: string): Like | undefined => { const l = read<Like>(LIKE)[normName(asked)]; return l?.family && !isBlocked(l.family) ? l : undefined; };

/* ---------- changed ---------- */
/** What a change does to the screens: the copies mpv has under the name let go, the open subtitle drawn again.
 *  (A test hands in its own.) */
let after = async (asked: string[]): Promise<void> => {
  await import('../subFont').then((m) => m.mpvForget(asked)).catch(() => undefined);
  if (typeof window !== 'undefined') { window.dispatchEvent(new CustomEvent('kt-fontchoice', { detail: { asked } })); window.dispatchEvent(new CustomEvent('kt-fonts-ready', { detail: { online: true } })); }
};
export const _after = (f: (asked: string[]) => Promise<void>): void => { after = f; };
const clean = (asked: string): string => asked.trim().replace(/^@/, '').trim();
/** «For this name use this font» (one that is here, or kept from a search), or «leave it». */
export async function setChoice(asked: string, c: Pick<FontChoice, 'use' | 'family' | 'computer' | 'source'>): Promise<boolean> {
  const k = normName(asked); if (!k || (c.use === 'font' && (!c.family || isBlocked(c.family)))) return false;
  write<FontChoice>(KEY, { ...read<FontChoice>(KEY), [k]: { asked: clean(asked), use: c.use, ...(c.use === 'font' ? { family: c.family, ...(c.computer ? { computer: true } : {}), ...(c.source ? { source: c.source } : {}) } : {}), at: Date.now() } });
  await after([clean(asked)]); return true;
}
/** Choices taken back (all of them when no name is given); what was taken back, to put it back with `putBack`. */
export async function undoChoice(asked?: string): Promise<FontChoice[]> {
  const all = read<FontChoice>(KEY); const ks = asked === undefined ? Object.keys(all) : [normName(asked)].filter((k) => all[k]); const gone = ks.map((k) => all[k]); if (!ks.length) return [];
  write(KEY, Object.fromEntries(Object.entries(all).filter(([k]) => !ks.includes(k)))); await after(gone.map((x) => x.asked)); return gone;
}
export async function putBack(list: FontChoice[]): Promise<void> { write(KEY, { ...read<FontChoice>(KEY), ...Object.fromEntries(list.filter(good).map((c) => [normName(c.asked), c])) }); await after(list.map((x) => x.asked)); }
/** «Not this one»: these files are not the font asked for (index.ts notThis removes them and asks again). */
export function refuse(asked: string, files: { bytes: Uint8Array; name?: string; ref?: string }[]): number {
  const k = normName(asked); if (!k || !files.length) return 0; const all = read<{ asked: string; not: Refusal[] }>(NOT); const not = [...refusalsOf(asked)]; let n = 0;
  for (const f of files) { const key = faceKey(f.bytes); if (!key || not.some((x) => x.key === key && x.ref === f.ref)) continue; not.push({ key, mark: faceMark(f.bytes), ...(f.name ? { name: f.name } : {}), ...(f.ref ? { ref: f.ref } : {}), at: Date.now() }); n++; }
  // (The last forty: a list only ever added to by hand.)
  if (n) write(NOT, { ...all, [k]: { asked: clean(asked), not: not.slice(-40) } }); return n;
}
/** Refusals of a name forgotten (all names when none is given). */
export async function unrefuse(asked?: string): Promise<void> { const all = read<{ asked: string; not: Refusal[] }>(NOT); const names = asked === undefined ? Object.values(all).map((x) => x.asked) : [clean(asked)]; if (asked === undefined) write(NOT, {}); else write(NOT, Object.fromEntries(Object.entries(all).filter(([k]) => k !== normName(asked)))); await after(names); }
/** The look-alike of a name kept, or let go (the font itself has come). */
export function setLike(asked: string, family: string | null): boolean {
  const all = read<Like>(LIKE); const k = normName(asked); if (!k || (family === null && !all[k])) return false;
  if (family === null) write(LIKE, Object.fromEntries(Object.entries(all).filter(([x]) => x !== k))); else write(LIKE, { ...all, [k]: { asked: clean(asked), family, at: Date.now() } }); return true;
}
/** (The copies a look-alike had in mpv's folder go with it.) */
export async function dropLike(asked: string): Promise<void> { if (setLike(asked, null)) await import('../subFont').then((m) => m.mpvForget([clean(asked)])).catch(() => undefined); }

/* ---------- applied ---------- */
/** The files of a family, from the first place that has it. */
const filesOf = (family: string, files: FontFile[]): FontPick | undefined => resolveFonts([family], files).found[normName(family)];
/**
 * A resolver's report with the user's choices in it: a name with a font chosen is drawn in that font (`chosen`),
 * whatever was found for it; a refused file is set aside (the next place's taken, else the name is missing); a missing
 * name with a look-alike is drawn in that (`like`), and still counted as missing by those who search. Pure.
 */
export function applyChoices(r: FontReport, files: FontFile[], by: { choice: (asked: string) => FontChoice | undefined; refused: (asked: string) => string[]; like: (asked: string) => Like | undefined } = { choice: choiceFor, refused: (a) => refusalsOf(a).flatMap((x) => (x.ref ? [x.ref] : [])), like: likeFor }): FontReport {
  const found: Record<string, FontPick> = { ...r.found }; const counts = { ...r.counts }; let missing = [...r.missing]; const asked = r.asked ?? [...Object.keys(r.found), ...r.missing]; let changed = false;
  // (A look-alike is not counted among the fonts found.)
  const put = (k: string, p: FontPick | undefined, name: string): void => { changed = true; const had = found[k]; if (had) counts[had.kind]--; if (p) { found[k] = p; if (!p.like) counts[p.kind]++; missing = missing.filter((x) => normName(x) !== k); } else { delete found[k]; if (!missing.some((x) => normName(x) === k)) missing.push(name); } };
  for (const name of asked) {
    const k = normName(name); const c = by.choice(name);
    if (c?.use === 'font') { const f = filesOf(c.family!, files); if (f) { if (normName(c.family!) !== k) put(k, { ...f, chosen: c.family! }, name); continue; } }
    const no = by.refused(name); if (no.length && found[k]?.refs.some((x) => no.includes(x))) { const left = filesOf(name, files.filter((f) => !no.includes(f.ref))); put(k, left, name); }
    if (c?.use === 'leave' || found[k]) continue;
    const l = by.like(name); const f = l && filesOf(l.family, files); if (f) put(k, { ...f, like: l.family }, name);
  }
  return changed ? { ...r, found, counts, missing } : r;
}
/** The names still to be looked for: those missing, those drawn in a look-alike, and those whose chosen font is not on
 *  the device any more (a backup put back on another one). */
export function stillWanted(r: FontReport): string[] {
  const asked = r.asked ?? [...Object.keys(r.found), ...r.missing]; return asked.filter((n) => { const p = r.found[normName(n)]; const c = choiceFor(n); if (c?.use === 'leave') return false; return !p || !!p.like || (c?.use === 'font' && !p.chosen && normName(c.family!) !== normName(n)); });
}
/** Every name with another font drawn for it (chosen, or a look-alike), newest first: for a player outside the app, which
 *  is handed the fonts before it reads the subtitle. */
export const allOthers = (): string[] => [...listChoices().filter((c) => c.use === 'font' && normName(c.family!) !== normName(c.asked)), ...Object.values(read<Like>(LIKE)).filter((l) => l?.asked && l.family)].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).map((x) => x.asked);
