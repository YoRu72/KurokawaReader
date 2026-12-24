// Every font on the device with its facts (facts.ts): what the app fetched, what the user added, his fonts folder and —
// asked for — the computer's own; the same font kept twice; the files that are damaged. Each file is read once and what
// it says is kept, so the page opens at once the next time. Loaded with the page that shows it.
import { duplicatesOf, factsOf, isBroken, type FontFacts } from '../../../../../shared/font-ts/facts';
import { lookOfFile, lookOfName, type Look } from '../../../../../shared/font-ts/kind';
import { sha256 as sha256Of } from './store';

export type ShelfPlace = 'fetched' | 'added' | 'folder' | 'computer';
export interface ShelfFont { /** How the app names the file (fontSources.ts fontBytes; tryout.ts tryHere). */ ref: string; /** (fetched, added) The app's own id for it. */ id?: string; file: string; path?: string; place: ShelfPlace; size: number; families: string[];
  /** Null until the file is read, or when it could not be. */ facts: FontFacts | null; /** What it looks like (kind.ts): from its letters once read, from its name until then. */ look?: Look; sha256?: string; /** (fetched) The source, when it came and when it was last drawn; kept by hand: never removed to make room. */ source?: string; fetchedAt?: number; lastUsed?: number; mine?: boolean }
export interface Shelf { fonts: ShelfFont[]; /** The same font in several files: the same bytes, or the same letters under other words. */ doubles: { why: 'bytes' | 'letters'; refs: string[] }[]; damaged: ShelfFont[]; read: number; total: number }
type KeptFacts = Record<string, { at: number; sha256: string; facts: FontFacts; look?: Look }>;
export interface ShelfDeps {
  /** What is on the device, unread. */
  list(computer: boolean): Promise<Omit<ShelfFont, 'facts' | 'look' | 'sha256'>[]>;
  bytes(ref: string): Promise<Uint8Array | null>;
  kept: { get(): Promise<KeptFacts>; put(v: KeptFacts): Promise<void> };
}
const KEPT = 'fontFacts'; const KEPT_MAX = 2000; const WORDS = 3000;
const nameOf = (p: string): string => p.replace(/^.*[\\/]/, '');
const defaults: ShelfDeps = {
  list: async (computer) => {
    const [F, I] = await Promise.all([import('../fonts'), import('./index')]); const net = new Map((await I.fetchedFonts().catch(() => [])).map((x) => [x.id, x]));
    const out: Omit<ShelfFont, 'facts' | 'look' | 'sha256'>[] = (await F.library()).map((x) => { const n = net.get(x.id); return { ref: `db:${x.id}`, id: x.id, file: x.file, place: n ? 'fetched' : 'added', size: x.size, families: x.families, ...(n ? { source: n.source, fetchedAt: n.fetchedAt, lastUsed: n.lastUsed, ...(n.mine ? { mine: true } : {}) } : {}) }; });
    const at = (place: ShelfPlace) => (x: { path: string; size: number; families: string[] }) => ({ ref: `path:${x.path}`, file: nameOf(x.path), path: x.path, place, size: x.size, families: x.families });
    out.push(...((await F.folderIndex().catch(() => null)) ?? []).map(at('folder'))); if (computer) out.push(...(await F.systemFonts().catch(() => [])).map(at('computer'))); return out;
  },
  bytes: async (ref) => (await import('../fontSources')).fontBytes(ref),
  kept: { get: async () => (await (await import('../../db')).db.getMeta<KeptFacts>(KEPT)) ?? {}, put: async (v) => (await import('../../db')).db.setMeta(KEPT, v) },
};
/** (A licence's whole text is long and the same in a hundred files: its beginning is kept; the file has the rest.) */
const short = (f: FontFacts): FontFacts => ({ ...f, ...(f.licence && f.licence.length > WORDS ? { licence: `${f.licence.slice(0, WORDS)}…` } : {}) });

/** The fonts of the device: listed at once (`on` gets the list before a file is read), then each one's facts as they
 *  are read. */
export async function readShelf(o: { signal?: AbortSignal; computer?: boolean; on?: (s: Shelf) => void } = {}, d: Partial<ShelfDeps> = {}): Promise<Shelf> {
  const D: ShelfDeps = { ...defaults, ...d }; const kept = await D.kept.get().catch((): KeptFacts => ({})); const now = Date.now(); let fresh = 0;
  const seen = new Set<string>(); const fonts: ShelfFont[] = (await D.list(o.computer === true)).filter((x) => !seen.has(x.ref) && seen.add(x.ref)).map((x) => { const k = kept[`${x.ref}|${x.size}`]; if (k) k.at = now; return { ...x, facts: k ? { ...k.facts, ...from(x) } : null, look: k?.look ?? lookOfName(x.families[0] ?? x.file), ...(k ? { sha256: k.sha256 } : {}) }; });
  const out = (): Shelf => { const read = fonts.filter((x) => x.facts); return { fonts: [...fonts], total: fonts.length, read: read.length, damaged: read.filter((x) => isBroken(x.facts!.damage)), doubles: duplicatesOf(read.map((x) => ({ id: x.ref, key: x.facts!.key, sha256: x.sha256 }))).map((g) => ({ why: g.why, refs: g.files.map((f) => f.id) })) }; };
  const tell = (): void => { try { o.on?.(out()); } catch { /* the page's */ } }; tell(); let last = Date.now();
  for (const x of fonts) {
    if (x.facts) continue; if (o.signal?.aborted) break; const b = await D.bytes(x.ref).catch(() => null); await new Promise((r) => { setTimeout(r, 0); }); if (!b) continue;
    const facts = short(factsOf(b)); const sha256 = await sha256Of(b).catch(() => ''); const look = lookOfFile(b, facts.family); x.facts = { ...facts, ...from(x) }; x.look = look; x.sha256 = sha256; kept[`${x.ref}|${x.size}`] = { at: now, sha256, facts, look }; fresh++; if (Date.now() - last > 250) { last = Date.now(); tell(); }
  }
  if (fresh) await D.kept.put(Object.fromEntries(Object.entries(kept).sort((a, b) => b[1].at - a[1].at).slice(0, KEPT_MAX))).catch(() => undefined);
  tell(); return out();
}
const from = (x: { source?: string; path?: string; fetchedAt?: number }): { from?: string; fetchedAt?: number } => ({ ...(x.source ?? x.path ? { from: x.source ?? x.path } : {}), ...(x.fetchedAt ? { fetchedAt: x.fetchedAt } : {}) });
