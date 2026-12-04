// Capture — what is kept on the user's device and what only in the app (Tools 0.25.1). With «Save captures
// automatically» off (the default, for everyone), a run's pictures and GIFs stay in the app's own working storage
// (private, never in the gallery) until the user saves them: «Save all», or a selection saved. Each result knows
// whether it is only in the app (`work`) and where it was saved (`saved`: one key per place), so saving twice to one
// place never copies twice and a pinned result is not taken for a saved one. Pure: the node tests run every rule here.
import type { Library, LibItem, LibBatch, LibEpisode } from './library';
import type { SectionPrefs } from './recipe';

/** A place a result was saved to, as a key: the phone's gallery, a picked folder (its address), a path, the web's zip. */
export function destKey(d: { uri?: string; dir?: string } | 'gallery' | 'zip'): string {
  if (d === 'gallery' || d === 'zip') return d;
  return d.uri ? `uri:${d.uri}` : `dir:${(d.dir ?? '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()}`;
}
/** Whether runs save by themselves (off unless the user turned it on). */
export const autoSaveOn = (p: Partial<SectionPrefs> | undefined): boolean => p?.autoSave === true;
/** Whether «Captures are no longer saved by themselves» is still to be said: once, to someone who used Capture before
 *  (an episode listed), never after it was closed or auto-save was turned on. */
export const needsSaveNotice = (p: Partial<SectionPrefs> | undefined, lib: Library): boolean => !p?.saveNotice && !autoSaveOn(p) && lib.episodes.length > 0;

/** Only in the app: made in the working storage and saved nowhere yet. */
export const isUnsaved = (it: LibItem): boolean => !!it.work && !(it.saved && it.saved.length);
/** Saved to that place already. */
export const savedAt = (it: LibItem, key: string): boolean => !!it.saved?.includes(key);
/** The results not saved yet (an episode's, or every one's), each path once. */
export function unsavedItems(lib: Library, epId?: string): LibItem[] {
  const seen = new Set<string>(); const out: LibItem[] = [];
  for (const e of lib.episodes) { if (epId && e.id !== epId) continue; for (const b of e.batches) for (const x of b.items) if (isUnsaved(x) && !seen.has(x.path)) { seen.add(x.path); out.push(x); } }
  return out;
}
/** What a save to `key` really copies: the paths asked for, less those already saved there (and each once). */
export function toSave(lib: Library, paths: string[], key: string): { go: string[]; skipped: string[] } {
  const by = new Map<string, LibItem>(); for (const e of lib.episodes) for (const b of e.batches) for (const x of b.items) if (!by.has(x.path)) by.set(x.path, x);
  const go: string[] = []; const skipped: string[] = []; const seen = new Set<string>();
  for (const p of paths) { if (seen.has(p)) continue; seen.add(p); const it = by.get(p); if (it && savedAt(it, key)) skipped.push(p); else go.push(p); }
  return { go, skipped };
}
/** The results saved to `key` marked so (their files stay where they are). */
export function markSaved(lib: Library, paths: Iterable<string>, key: string): Library {
  const set = new Set(paths); if (!set.size) return lib;
  return { v: 1, episodes: lib.episodes.map((e) => (e.batches.some((b) => b.items.some((x) => set.has(x.path))) ? { ...e, batches: e.batches.map((b) => ({ ...b, items: b.items.map((x) => (set.has(x.path) && !savedAt(x, key) ? { ...x, saved: [...(x.saved ?? []), key] } : x)) })) } : e)) };
}
/** One result's mark: «only in the app», «saved», or none (a result from before, already on the device). */
export const markOf = (it: LibItem): 'unsaved' | 'saved' | 'device' => (isUnsaved(it) ? 'unsaved' : it.work ? 'saved' : 'device');

/** «Clear unsaved»: every result only in the app taken off the list; what was taken (for Undo) and the files to delete. */
export interface Cleared { epId: string; batch: LibBatch }
export function clearUnsaved(lib: Library): { lib: Library; removed: Cleared[]; files: string[] } {
  const removed: Cleared[] = []; const files: string[] = [];
  const episodes = lib.episodes.map((e): LibEpisode => {
    if (!e.batches.some((b) => b.items.some(isUnsaved))) return e;
    const batches: LibBatch[] = [];
    for (const b of e.batches) {
      const gone = b.items.filter(isUnsaved); if (!gone.length) { batches.push(b); continue; }
      removed.push({ epId: e.id, batch: { ...b, items: gone } }); files.push(...gone.map((x) => x.path));
      const left = b.items.filter((x) => !isUnsaved(x)); if (left.length || b.all) batches.push({ ...b, items: left });
    }
    return { ...e, batches, state: batches.length ? e.state : e.state === 'saved' ? 'new' : e.state };
  });
  return { lib: removed.length ? { v: 1, episodes } : lib, removed, files };
}
/** Undo of «Clear unsaved»: the results put back in their batches (a batch that went, back in its place by time). */
export function restoreCleared(lib: Library, removed: Cleared[]): Library {
  let episodes = lib.episodes;
  for (const r of removed) {
    episodes = episodes.map((e) => {
      if (e.id !== r.epId) return e; const had = e.batches.find((b) => b.id === r.batch.id);
      const batches = had ? e.batches.map((b) => (b.id !== r.batch.id ? b : { ...b, items: [...b.items, ...r.batch.items.filter((x) => !b.items.some((y) => y.path === x.path))] }))
        : [...e.batches, r.batch].sort((a, b) => b.at - a.at);
      return { ...e, batches, state: e.state === 'new' ? 'saved' : e.state };
    });
  }
  return { v: 1, episodes };
}
/** The working storage's folders no listed result is in any more (an episode taken off the list, an old batch let go):
 *  deleted with «Clear unsaved». `entries`: the folders and files at the top of the working storage, as full paths. */
export function orphanEntries(lib: Library, entries: string[]): string[] {
  const norm = (p: string) => p.replace(/\\/g, '/').replace(/\/+$/, '');
  const used = lib.episodes.flatMap((e) => e.batches.flatMap((b) => [b.dir, ...b.items.map((x) => x.path)])).map(norm);
  return entries.filter((x) => { const n = norm(x); const base = n.split('/').pop() ?? ''; if (base === '.nomedia' || base === '.keep') return false; return !used.some((u) => u === n || u.startsWith(`${n}/`)); });
}
/** Whether a path is inside the working storage. */
export const inWork = (path: string, work: string): boolean => { if (!work) return false; const n = path.replace(/\\/g, '/'); const w = work.replace(/\\/g, '/').replace(/\/+$/, ''); return n === w || n.startsWith(`${w}/`); };

/* ---- Tools 0.25.1: videos from links, and the cache ---- */
/** Where a video fetched from a link goes: the app's cache (the default), the device, or asked each time. */
export const linkVideoChoice = (p: Partial<SectionPrefs> | undefined): 'cache' | 'phone' | 'ask' => (p?.linkVideo === 'phone' || p?.linkVideo === 'ask' ? p.linkVideo : 'cache');
/** An episode whose video is only in the app's cache (still there). */
export const hasCachedVideo = (e: LibEpisode): boolean => !!e.cached && !e.videoGone && !e.task;
/** Saved to that place already (a video saved twice copies nothing). */
export const videoSavedAt = (e: LibEpisode, key: string): boolean => !!e.videoSaved?.includes(key);
/** The video marked saved to `key` (its name `where` said afterwards). */
export function markVideoSaved(lib: Library, epId: string, key: string, where: string): Library {
  return { v: 1, episodes: lib.episodes.map((e) => (e.id !== epId ? e : { ...e, videoSaved: e.videoSaved?.includes(key) ? e.videoSaved : [...(e.videoSaved ?? []), key], videoWhere: where })) };
}
/** The cached video let go: the episode keeps its captures (saved ones untouched), it can no longer be picked from. */
export const markVideoGone = (lib: Library, epId: string): Library => ({ v: 1, episodes: lib.episodes.map((e) => (e.id !== epId ? e : { ...e, videoGone: true })) });
/** After its captures were saved: whether to offer «Delete the cached video» (a cached video still there), and whether
 *  the switch deletes it by itself (on, and nothing of the episode left unsaved). */
export function afterSave(e: LibEpisode, p: Partial<SectionPrefs> | undefined): { offer: boolean; auto: boolean } {
  const offer = hasCachedVideo(e); const left = e.batches.some((b) => b.items.some(isUnsaved));
  return { offer, auto: offer && p?.dropVideoAfterSave === true && !left };
}
/** «Clear cache»: what goes — the cached videos (each episode's), the unsaved results (their count, pinned among them
 *  said apart), the scan cache and the pictures of episodes — and what stays: every saved result and anything on the
 *  device. `sizes`: the bytes of each video (by path), of the working storage's unsaved files and left-overs, of the scans. */
export interface CachePlan { videos: { epId: string; path: string; bytes: number }[]; unsaved: number; pinned: number; files: string[]; bytes: number; scans: number }
export function cachePlan(lib: Library, sizes: { videos: Record<string, number>; unsaved: number; scans: number }): CachePlan {
  const videos = lib.episodes.filter(hasCachedVideo).map((e) => ({ epId: e.id, path: e.src, bytes: sizes.videos[e.src] ?? 0 }));
  const un = unsavedItems(lib);
  return { videos, unsaved: un.length, pinned: un.filter((x) => x.pinned).length, files: un.map((x) => x.path), scans: sizes.scans, bytes: videos.reduce((a, v) => a + v.bytes, 0) + sizes.unsaved + sizes.scans };
}
/** The cache cleared in the list: the videos marked gone, the unsaved results taken off. */
export function applyCachePlan(lib: Library, plan: CachePlan): Library {
  let next = clearUnsaved(lib).lib; for (const v of plan.videos) next = markVideoGone(next, v.epId); return next;
}

/** An episode's results, saved or not (Tools 0.25.1, the card's line): all on the device, none yet, or some. */
export function saveStateOf(e: LibEpisode): { state: 'all' | 'none' | 'part'; saved: number; total: number } {
  const xs = e.batches.flatMap((b) => b.items); const total = xs.length; const saved = xs.filter((x) => !isUnsaved(x)).length;
  return { state: !total || saved === total ? 'all' : saved ? 'part' : 'none', saved, total };
}
