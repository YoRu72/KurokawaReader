// A torrent cached on a debrid service downloaded as one file: the services that hold it asked for the episode's own
// direct link (the file the stream names, else the episode's file of a pack, else the largest video), and that link
// added as an HTTP download. Not cached, or every service failing: null, and the caller adds the magnet as before.
// Ported from Harbor's views/play-picker/use-pick-handler.ts (pick → debrid → direct download) and
// lib/download/season-download.ts (per-episode debrid fallback), MIT, over src/streams/resolve.ts.
import { getEngine } from '../engine';
import type { Task } from '../engine/types';
import { debridOn, debridServices, type Debrid, type DebridId, type DebridLink, type EpisodeHint } from '../debrid';
import { checkCached, resolveViaDebrids } from '../streams/resolve';

export interface DebridSource { infoHash?: string; fileIdx?: number; libraryFile?: string; cached?: Partial<Record<DebridId, boolean>> }
/** The services a download may go through: those with a key, when the Debrid add-on is on. */
export const downloadServices = async (): Promise<Debrid[]> => (debridOn() ? debridServices().catch(() => [] as Debrid[]) : []);

/** The direct link of a cached torrent's episode file, or null (not cached, no service, or every service failing). */
export async function debridLinkFor(s: DebridSource, o: { hint?: EpisodeHint; services?: Debrid[]; signal?: AbortSignal } = {}): Promise<{ link: DebridLink; via: Debrid } | null> {
  if (!s.infoHash) return null;
  const services = o.services ?? (await downloadServices()); if (!services.length) return null;
  const signal = o.signal ?? new AbortController().signal;
  await checkCached(s, services, signal).catch(() => undefined);
  const r = await resolveViaDebrids(s, services, signal, o.hint).catch(() => null);
  return r?.ok ? { link: r.data, via: r.via } : null;
}

/** A link from a service added as an HTTP download, the service kept on the task. */
export function addDebridLink(l: { link: DebridLink; via: Debrid }, o: { meta?: Task['meta']; dir?: string }): Promise<Task> {
  return getEngine().add({ source: { url: l.link.url }, name: l.link.name || undefined, sequential: false, meta: { ...(o.meta ?? {}), debrid: l.via.id, ...(l.link.size ? { videoSize: l.link.size } : {}) }, ...(o.dir ? { dir: o.dir } : {}) });
}

/** A cached torrent's episode downloaded through debrid as one file; null when it cannot be (the magnet then). */
export async function addViaDebrid(s: DebridSource, o: { hint?: EpisodeHint; meta?: Task['meta']; dir?: string; services?: Debrid[]; signal?: AbortSignal }): Promise<Task | null> {
  const l = await debridLinkFor(s, o); if (!l) return null;
  return addDebridLink(l, o).catch(() => null);
}
