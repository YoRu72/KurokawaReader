// Every video downloaded, by site and id: what a list marks «Downloaded» and «Only new ones» leaves out. The shell writes it
// the moment a video is there (KtVideoArchive.java, vtarchive.rs); a copy stands in the app's own storage, so a profile
// carried to another device brings it along, and a shell without one (the older desktop) works from the copy alone.
import { ktPlugin } from '../native';
import { getEngine } from '../engine';
import { joinedKey, videoKey } from './archiveKey';

export interface Got { key: string; at: number; title: string }
type Wire = [string, number, string];
interface Shell { videoArchive?(o: { op: string; keys?: string[]; items?: Wire[] }): Promise<{ items: Wire[] }>; videoSubs?(o: { id: string; langs: string[]; args?: string[] }): Promise<{ ok: boolean }> }
const COPY = 'kt.videoArchive.done'; const FOLLOWED = 'kt.videoArchive'; const JOINED = 'kt.vkeysIn'; const COPY_MAX = 5000;

/** The shell's part, where it has one (an older one does not: the page then keeps subtitles in the download itself). */
export const shell = (): Shell | null => (window.kurokawaTools ?? ktPlugin()) as unknown as Shell | null;
export const hasArchive = (): boolean => { const s = shell(); return !!s && (!!ktPlugin() || typeof s.videoArchive === 'function'); };
export const canAskSubs = (): boolean => { const s = shell(); return !!s && (!!ktPlugin() || typeof s.videoSubs === 'function'); };

const parse = (k: string): unknown[] => { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]') as unknown; return Array.isArray(v) ? v : []; } catch { return []; } };
const wires = (xs: unknown[]): Wire[] => xs.flatMap((x) => (Array.isArray(x) && typeof x[0] === 'string' && x[0] ? [[x[0], Number(x[1]) || 0, String(x[2] ?? '')] as Wire] : []));
const mapOf = (xs: Wire[]): Map<string, Got> => new Map(xs.map(([key, at, title]) => [key, { key, at, title }]));
function mirror(m: Map<string, Got>): void { try { localStorage.setItem(COPY, JSON.stringify([...m.values()].sort((a, b) => a.at - b.at).slice(-COPY_MAX).map((g) => [g.key, g.at, g.title]))); } catch { /* full: the shell's stays */ } }

/** What is downloaded according to the shell and the copy: each fills in what the other lacks (a profile brought here, a fresh start). */
export async function archiveMap(): Promise<Map<string, Got>> {
  const s = hasArchive() ? shell() : null; const copy = wires(parse(COPY)); const first = localStorage.getItem(JOINED) !== '1';
  // (Once: what earlier versions kept of the follows' videos, under one name each, and the finished ones still in the list.)
  const older: Wire[] = first ? parse(FOLLOWED).filter((k): k is string => typeof k === 'string').map((k) => [joinedKey(k), 0, '']) : [];
  if (first || !s) { const done = (await getEngine().list().catch(() => [])).filter((x) => x.kind === 'video' && x.state === 'done' && x.source.url && !(x.meta as { section?: string } | undefined)?.section); for (const x of done) older.push([String((x.meta as { vkey?: string } | undefined)?.vkey || videoKey(x.source.url!)), x.doneAt ?? 0, x.name ?? '']); }
  let m = mapOf([...older, ...copy]);
  if (s) try {
    const have = mapOf(wires((await s.videoArchive!({ op: 'list' }))?.items ?? [])); const lack = [...m.values()].filter((g) => !have.has(g.key)).map((g): Wire => [g.key, g.at, g.title]);
    m = lack.length ? mapOf(wires((await s.videoArchive!({ op: 'add', items: lack }))?.items ?? [])) : have;
    try { localStorage.setItem(JOINED, '1'); } catch { /* asked again next time */ }
  } catch { /* the copy alone */ }
  mirror(m); return m;
}
/** Marks taken off (all of them with no keys): the shell's, the copy's, and what the follows remember of them. */
export async function forget(keys?: string[]): Promise<void> {
  const gone = keys ? new Set(keys) : null; const m = mapOf(wires(parse(COPY))); if (gone) for (const k of gone) m.delete(k); else m.clear(); mirror(m);
  try { localStorage.setItem(FOLLOWED, JSON.stringify(gone ? parse(FOLLOWED).filter((k) => typeof k === 'string' && !gone.has(joinedKey(k))) : [])); localStorage.setItem(JOINED, '1'); } catch { /* none */ }
  if (hasArchive()) await shell()!.videoArchive!(keys ? { op: 'remove', keys } : { op: 'clear' }).catch(() => undefined);
}
/** Marks put back (an undo). */
export async function remark(xs: Got[]): Promise<void> {
  const m = mapOf(wires(parse(COPY))); for (const g of xs) m.set(g.key, g); mirror(m);
  if (hasArchive()) await shell()!.videoArchive!({ op: 'add', items: xs.map((g) => [g.key, g.at, g.title]) }).catch(() => undefined);
}
