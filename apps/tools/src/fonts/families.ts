// The Fonts page's list, as plain logic: the files on the device put together by family, what each family is (its kind,
// scripts, weights, size, when it was last drawn), searched by every name it has, narrowed by kind, script and place,
// and sorted; the copies that can go and the fetched ones nobody has drawn for long. Pure; tests/fontspagelogic.cjs.
import type { ShelfFont, ShelfPlace } from '../player/fontNet/shelf';
import type { ScriptName } from '../../../../shared/font-ts/facts';
import type { AnyKind, Hand, Look } from '../../../../shared/font-ts/kind';
import { isBlocked } from '../../../../shared/font-ts/normalise';

export interface Family {
  key: string; name: string; /** Every name any of its files goes by. */ names: string[]; /** Lightest upright first. */ files: ShelfFont[];
  places: ShelfPlace[]; size: number; weights: number[]; variable: boolean; italic: boolean; look: Look | null; scripts: ScriptName[]; hands: Hand[];
  /** Last drawn, else when it came; 0: not known. */ used: number; /** Some file is not read yet. */ unread: boolean; damaged: boolean;
}
export const nameKey = (s: string): string => s.trim().replace(/^@/, '').toLowerCase().replace(/\s+/g, ' ');
const fold = (s: string): string => s.normalize('NFKD').replace(/[\u0300-\u036f\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const ownName = (f: ShelfFont): string => (f.facts?.family || f.families[0] || f.file.replace(/\.[^.]+$/, '')).trim();
const BROKEN = new Set(['notFont', 'cut', 'noLetters']);
export const isDamaged = (f: ShelfFont): boolean => !!f.facts?.damage.some((d) => BROKEN.has(d));
/** The weights a file is drawn in: a variable one the usual steps between its lightest and heaviest. */
export function stepsOf(f: ShelfFont): number[] {
  const x = f.facts; if (!x) return []; if (!x.weights) return [x.weight]; const [a, z] = x.weights;
  const s = [100, 200, 300, 400, 500, 600, 700, 800, 900].filter((w) => w >= a && w <= z); return s.length ? s : [Math.round((a + z) / 2)];
}
/** A script the font can really write in (its letters no line does without), Latin counted only when it is not just
 *  there for a few names. */
const scriptsIn = (f: ShelfFont): ScriptName[] => (f.facts?.scripts ?? []).filter((s) => s.whole).map((s) => s.script);
const CJK: ScriptName[] = ['kana', 'han', 'hangul'];
export const handsOf = (s: ScriptName[]): Hand[] => [...(s.includes('arabic') ? ['arabic' as const] : []), ...(s.some((x) => CJK.includes(x)) ? ['cjk' as const] : []), ...(s.includes('latin') ? ['latin' as const] : [])];

/** The files put together by the family each says it is. The families the owner never wants are left out. */
export function familiesOf(fonts: ShelfFont[]): Family[] {
  const by = new Map<string, ShelfFont[]>();
  for (const f of fonts) { const n = ownName(f); if (!n || isBlocked(n) || f.families.some(isBlocked)) continue; const k = nameKey(n); const l = by.get(k); if (l) l.push(f); else by.set(k, [f]); }
  const out: Family[] = [];
  for (const [key, files] of by) {
    files.sort((a, b) => Number(a.facts?.italic ?? false) - Number(b.facts?.italic ?? false) || (a.facts?.weight ?? 400) - (b.facts?.weight ?? 400) || a.file.localeCompare(b.file));
    const scripts = [...new Set(files.flatMap(scriptsIn))]; const regular = files.find((f) => f.facts && !f.facts.italic && f.facts.weight >= 400) ?? files[0];
    out.push({
      key, name: ownName(files[0]), names: [...new Set(files.flatMap((f) => [...f.families, ...(f.facts?.names ?? [])]))], files, places: [...new Set(files.map((f) => f.place))], size: files.reduce((a, f) => a + f.size, 0),
      weights: [...new Set(files.flatMap(stepsOf))].sort((a, b) => a - b), variable: files.some((f) => !!f.facts?.weights), italic: files.some((f) => f.facts?.italic), look: regular.look ?? null, scripts, hands: handsOf(scripts),
      used: Math.max(0, ...files.map((f) => f.lastUsed ?? f.fetchedAt ?? 0)), unread: files.some((f) => !f.facts), damaged: files.every((f) => isDamaged(f)),
    });
  }
  return out;
}
/** The file a family's row and its first sample are drawn with: a regular upright one, one that is not damaged. */
export function faceOf(f: Family): ShelfFont {
  const ok = f.files.filter((x) => !isDamaged(x)); const l = ok.length ? ok : f.files;
  return [...l].sort((a, b) => Number(a.facts?.italic ?? false) - Number(b.facts?.italic ?? false) || Math.abs((a.facts?.weight ?? 400) - 400) - Math.abs((b.facts?.weight ?? 400) - 400) || a.size - b.size)[0];
}
/** The kind shown for a family, of the script it is mostly for: `first` the one the user reads. */
export function kindOf(f: Pick<Family, 'look' | 'hands'>, first: Hand = 'latin'): { hand: Hand; kind: AnyKind } | null {
  const l = f.look; if (!l) return null; const order: Hand[] = [...new Set<Hand>([...(f.hands.includes('arabic') && l.arabic ? ['arabic' as const] : []), first, ...f.hands, 'arabic', 'cjk', 'latin'])];
  for (const h of order) { const k = l[h]; if (k && (!f.hands.length || f.hands.includes(h))) return { hand: h, kind: k }; } return null;
}

/* ---------- narrowed and sorted ---------- */
export type SortBy = 'name' | 'kind' | 'used' | 'size';
export interface Narrow { q?: string; /** «arabic:kufi». */ kind?: string; script?: ScriptName; place?: ShelfPlace }
const hits = (f: Family, words: string[]): boolean => { const l = f.names.map(fold); const all = l.join(' | '); return words.every((w) => all.includes(w)); };
export const kindId = (k: { hand: Hand; kind: AnyKind }): string => `${k.hand}:${k.kind}`;
/** Every kind a family has, one for each script it writes. */
const kindsOf = (f: Family): string[] => f.hands.flatMap((h) => (f.look?.[h] ? [kindId({ hand: h, kind: f.look[h]! })] : []));
export function narrowed(all: Family[], n: Narrow): Family[] {
  const words = fold(n.q ?? '').split(' ').filter(Boolean);
  return all.filter((f) => (!n.place || f.places.includes(n.place)) && (!n.script || f.scripts.includes(n.script)) && (!n.kind || kindsOf(f).includes(n.kind)) && (!words.length || hits(f, words)));
}
export function sorted(all: Family[], by: SortBy, lang?: string): Family[] {
  const c = new Intl.Collator(lang, { numeric: true, sensitivity: 'base' }); const name = (a: Family, b: Family): number => c.compare(a.name, b.name);
  const kind = new Map(all.map((f) => { const k = kindOf(f); return [f.key, k ? `${k.hand === 'arabic' ? 0 : k.hand === 'latin' ? 1 : 2}${k.kind}` : '9']; }));
  return [...all].sort((a, b) => (by === 'size' ? b.size - a.size : by === 'used' ? b.used - a.used : by === 'kind' ? kind.get(a.key)!.localeCompare(kind.get(b.key)!) : 0) || name(a, b));
}
/** The chips worth showing: the kinds, scripts and places there are, the commonest first; none when all are the same. */
export function chipsOf(all: Family[]): { kinds: { id: string; n: number }[]; scripts: { id: ScriptName; n: number }[]; places: { id: ShelfPlace; n: number }[] } {
  const count = <T extends string>(ids: (f: Family) => T[]): { id: T; n: number }[] => { const m = new Map<T, number>(); for (const f of all) for (const id of new Set(ids(f))) m.set(id, (m.get(id) ?? 0) + 1); return [...m].map(([id, n]) => ({ id, n })).sort((a, b) => b.n - a.n); };
  const some = <T,>(l: T[]): T[] => (l.length > 1 ? l : []); const order: ShelfPlace[] = ['fetched', 'added', 'folder', 'computer'];
  return { kinds: some(count(kindsOf)), scripts: some(count((f) => f.scripts)), places: some(count((f) => f.places).sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))) };
}

/* ---------- what can go ---------- */
export interface Uses { /** The names of fonts chosen: for subtitles, for the interface, for a name a subtitle asks. */ chosen: string[]; now?: number }
const DAY = 86_400_000; export const UNUSED_DAYS = 60;
const chosenOf = (u: Uses): Set<string> => new Set(u.chosen.map(nameKey));
/** Copies of the app's that another file makes needless, and the bytes they take: the same font twice, where the one
 *  that stays has every name of the one that goes (a subtitle asks by name). His own folder's file stays, never offered. */
export function sparesOf(fonts: ShelfFont[], doubles: { refs: string[] }[]): ShelfFont[] {
  const by = new Map(fonts.map((f) => [f.ref, f])); const out = new Set<ShelfFont>(); const names = (f: ShelfFont): Set<string> => new Set([...f.families, ...(f.facts?.names ?? [])].map(nameKey));
  for (const g of doubles) {
    // (The computer's own fonts are read only while the player may use them: they make nothing needless.)
    const files = g.refs.map((r) => by.get(r)).filter((f): f is ShelfFont => !!f && f.place !== 'computer' && !isDamaged(f)); if (files.length < 2) continue;
    const rank = (f: ShelfFont): number => (f.place === 'folder' ? 0 : f.mine ? 1 : f.place === 'added' ? 2 : 3); files.sort((a, b) => rank(a) - rank(b) || names(b).size - names(a).size || (b.lastUsed ?? 0) - (a.lastUsed ?? 0));
    const stay: ShelfFont[] = []; for (const f of files) { const n = names(f); if (f.id && stay.some((s) => { const have = names(s); return [...n].every((x) => have.has(x)); })) out.add(f); else stay.push(f); }
  }
  return [...out];
}
/** Fonts the app fetched by itself that no subtitle has drawn for two months and nothing is set to. */
export function unusedOf(fonts: ShelfFont[], u: Uses): ShelfFont[] {
  const set = chosenOf(u); const now = u.now ?? Date.now();
  return fonts.filter((f) => f.id && f.place === 'fetched' && !f.mine && (f.lastUsed ?? f.fetchedAt ?? now) < now - UNUSED_DAYS * DAY && ![...f.families, ...(f.facts?.names ?? [])].some((n) => set.has(nameKey(n))));
}
