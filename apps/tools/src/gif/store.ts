// GIF — what is kept between visits: the projects made or begun (opened again with everything as it was) and the
// person's own presets. In the app's database: a list of light rows for the start, and each project by itself. A
// picture laid over one is kept beside it and goes with it.
import { db } from '../db';
import { cleanLook, type GifLook } from '../capture/gifLook';
import { getSettings, updateSettings } from '../settings';
import { pictureKey } from './draw';
import { cleanProject, type Format, type GifProject } from './project';

/** A kept project as the start shows it. `from`: the file it was opened from (a moving picture that was taken apart is
 *  taken apart again). */
export interface Row { id: string; name: string; at: number; /** A small JPEG (data:). */ thumb: string; len: number; kind: GifProject['src']['kind']; from: string;
  /** Every picture ever laid over it (one taken off can come back by undo): they go when it goes. */ pics?: string[]; /** Deleted, its undo still offered. */ gone?: boolean }
const LIST = 'gif:projects'; const one = (id: string): string => `gif:project:${id}`; export const KEPT = 30;
let line: Promise<unknown> = Promise.resolve();
/** One after another: two saves at once must not lose a row. */
const inTurn = <T>(fn: () => Promise<T>): Promise<T> => { const q = line.then(fn, fn); line = q.catch(() => undefined); return q; };

const allRows = async (): Promise<Row[]> => ((await db.getMeta<Row[]>(LIST).catch(() => undefined)) ?? []).filter((r) => r && typeof r.id === 'string').sort((a, b) => b.at - a.at);
export const projects = async (): Promise<Row[]> => (await allRows()).filter((r) => !r.gone);
const picturesOf = (p: unknown): string[] => ((p as Partial<GifProject> | undefined)?.layers ?? []).flatMap((l) => (l?.kind === 'picture' && l.pic ? [l.pic] : []));
async function forget(out: Row[], rows: Row[]): Promise<void> {
  // (A picture two projects share stays while one of them does.)
  const used = new Set<string>(); const picsOf = async (r: Row) => [...(r.pics ?? []), ...picturesOf(await db.getMeta(one(r.id)).catch(() => undefined))]; for (const r of rows) for (const x of await picsOf(r)) used.add(x);
  for (const r of out) { const pics = await picsOf(r); await db.deleteMeta(one(r.id)).catch(() => undefined); for (const x of new Set(pics)) if (!used.has(x)) await db.deleteFile(pictureKey(x)).catch(() => undefined); }
}
/** The project kept as it is now, first in the list; the oldest past the limit go. */
export function keepProject(p: GifProject, from: string, thumb: string | null): Promise<void> {
  return inTurn(async () => {
    const had = await allRows(); const old = had.find((r) => r.id === p.id); const pics = [...new Set([...(old?.pics ?? []), ...picturesOf(p)])]; const row: Row = { id: p.id, name: p.src.name, at: Date.now(), thumb: thumb ?? old?.thumb ?? '', len: p.b - p.a, kind: p.src.kind, from, ...(pics.length ? { pics } : {}) };
    const all = [row, ...had.filter((r) => r.id !== p.id)]; const rows = all.slice(0, KEPT); await db.setMeta(one(p.id), JSON.parse(JSON.stringify(p)) as unknown); await db.setMeta(LIST, rows); if (all.length > KEPT) await forget(all.slice(KEPT), rows);
  });
}
/** Null: it cannot be read here (a later version's, or the database just now) — never a reason to delete it. */
export async function readProject(id: string, phone: boolean): Promise<GifProject | null> { return cleanProject(await db.getMeta(one(id)).catch(() => undefined), phone); }
export function dropProject(id: string): Promise<void> { return inTurn(async () => { const all = await allRows(); const rows = all.filter((r) => r.id !== id); await db.setMeta(LIST, rows); await forget(all.filter((r) => r.id === id), rows); }); }
/** A row taken off the list alone (its undo puts it back; dropProject deletes the rest). */
export function hideRow(id: string): Promise<Row | null> { return inTurn(async () => { const rows = await allRows(); const r = rows.find((x) => x.id === id) ?? null; await db.setMeta(LIST, rows.map((x) => (x.id === id ? { ...x, gone: true } : x))); return r; }); }
export function showRow(r: Row): Promise<void> { return inTurn(async () => { await db.setMeta(LIST, [...(await allRows()).filter((x) => x.id !== r.id), r]); }); }
/** Those whose undo was still offered when the app was closed: deleted now, once in a run. */
let swept = false; export function sweepGone(): Promise<void> { if (swept) return Promise.resolve(); swept = true; return inTurn(async () => { const all = await allRows(); const out = all.filter((r) => r.gone); if (!out.length) return; const rows = all.filter((r) => !r.gone); await db.setMeta(LIST, rows); await forget(out, rows); }); }

/* ---------- presets: a look, its limit and what it is saved as ---------- */
export interface Preset { id: string; name: string; look: GifLook; limit: number | null; format: Format }
const base = cleanLook({}); const MB = 1024 * 1024;
/** The ones the app comes with; their names are said in the reader's language (gifPreset_<id>). */
export const PRESETS: readonly Omit<Preset, 'name'>[] = [
  { id: 'chat', look: { ...base, quality: 'balanced', fps: 12, width: 480 }, limit: 8 * MB, format: 'gif' },
  { id: 'sticker', look: { ...base, quality: 'small', fps: 10, width: 320 }, limit: 2 * MB, format: 'gif' },
  { id: 'sharp', look: { ...base, quality: 'best', fps: 20, width: 800 }, limit: null, format: 'gif' },
];
export const OWN_MOST = 12;
export function ownPresets(): Preset[] {
  const x: unknown = getSettings().capture?.gifPresets; return (Array.isArray(x) ? x : []).flatMap((o: Partial<Preset>) => (o && typeof o.id === 'string' && typeof o.name === 'string' && o.name.trim() ? [{ id: o.id, name: o.name.slice(0, 40), look: cleanLook(o.look), limit: typeof o.limit === 'number' && o.limit > 0 ? o.limit : null, format: o.format === 'webp' || o.format === 'mp4' ? o.format : 'gif' as const }] : [])).slice(0, OWN_MOST);
}
const write = (gifPresets: Preset[]): void => { updateSettings({ capture: { ...(getSettings().capture ?? { presets: [] }), gifPresets } }); };
export function addPreset(name: string, p: Pick<GifProject, 'look' | 'limit' | 'format'>): Preset { const x: Preset = { id: `my${Date.now().toString(36)}`, name: name.trim().slice(0, 40), look: { ...p.look }, limit: p.limit, format: p.format }; write([x, ...ownPresets()].slice(0, OWN_MOST)); return x; }
export const setPresets = write;
/** Whether the project looks as the preset says. */
export const isPreset = (p: Pick<GifProject, 'look' | 'limit' | 'format'>, x: Pick<Preset, 'look' | 'limit' | 'format'>): boolean => p.limit === x.limit && p.format === x.format && JSON.stringify(cleanLook(p.look)) === JSON.stringify(cleanLook(x.look));
