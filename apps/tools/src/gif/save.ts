// GIF — where a finished one goes: its folder and its name, and its place in Capture's library, so that the gallery
// shows it — with its episode when that is one of the library's, else with the others made here.
import { t } from '../i18n';
import type { CaptureIO } from '../capture/io';
import { addBatch, batchFromClips, findEp, srcKey, type Library } from '../capture/library';
import { getLib, setLib } from '../capture/live';
import { safePart, timeToken, unique } from '../capture/naming';
import type { GifProject } from './project';

/** A phone's Pictures/Kurokawa, a computer's downloads folder. */
async function folder(io: CaptureIO): Promise<string> { const d = await io.defaultDir(); if (io.kind !== 'android') return d; const k = io.join(d, 'Kurokawa'); await io.mkdir(k).catch(() => undefined); return k; }
/** A new file's path: the source's name, and the moment for a video. */
export async function newFile(p: GifProject, io: CaptureIO): Promise<string> {
  const dir = await folder(io); const stem = safePart(p.src.name.replace(/\.[a-z0-9]{2,4}$/i, ''), 80) || 'GIF'; const had = new Set((await io.names(dir)).map((x) => x.toLowerCase())); return io.join(dir, unique(p.src.kind === 'video' ? `${stem} ${timeToken(p.a)}` : stem, p.format, had));
}
const MADE = 'gif:made';
export async function noteMade(p: GifProject, from: string, out: string): Promise<void> {
  const dir = out.replace(/[\\/][^\\/]*$/, ''); const b = batchFromClips({ dir, files: [out] }, undefined, [p.src.kind === 'video' ? [{ a: p.a, b: p.b }] : []]); const batch = { ...b, items: b.items.map((x) => ({ ...x, kind: p.format === 'mp4' ? ('clip' as const) : ('gif' as const) })) };
  let lib: Library = getLib(); const own = p.src.kind === 'video' && from ? lib.episodes.find((e) => !e.post && srcKey(e.src) === srcKey(from)) : undefined; let id = own?.id ?? lib.episodes.find((e) => e.src === MADE)?.id;
  if (!id || !findEp(lib, id)) { id = `gifs${Date.now().toString(36)}`; lib = { v: 1, episodes: [{ id, src: MADE, name: t('navGif'), size: 0, mtime: 0, addedAt: Date.now(), state: 'saved', batches: [], post: { link: MADE } }, ...lib.episodes] }; } setLib(addBatch(lib, id, batch));
}
