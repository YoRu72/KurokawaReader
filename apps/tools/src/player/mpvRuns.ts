// (mpv) A plain-text subtitle mpv draws — inside the file, or beside it — whose lines mix Arabic and Latin: its cues
// read (the file beside it, or ffmpeg's copy of the file's own track — local files only) and handed to mpv as ASS with
// per-run fonts (runAss.ts), which mpv then draws in its place. Styled tracks are never touched.
import type { MpvControl, MpvTrack } from './mpv';
import type { Cue } from './subs';

const PLAIN = /^(subrip|srt|webvtt|vtt|mov_text|text|tx3g)$/i;
type InFile = Map<string, Promise<import('./embedded').EmbeddedSub[]>>;

async function cuesOf(tr: MpvTrack, videoPath: string | undefined, inFile: InFile): Promise<Cue[] | null> {
  const S = await import('./subs'); let bytes: Uint8Array | null = null; let name = 'x.srt';
  if (tr.external) {
    if (!tr.file || /^[a-z]+:\/\//i.test(tr.file)) return null;
    const { readLocal } = await import('./files'); bytes = await readLocal(tr.file).catch(() => null); name = tr.file;
  } else {
    if (!videoPath || tr.ffIndex === undefined) return null;
    const E = await import('./embedded'); if (!E.canReadEmbedded()) return null;
    let all = inFile.get(videoPath); if (!all) { all = E.embeddedSubs(videoPath); inFile.set(videoPath, all); }
    const one = (await all.catch(() => [])).find((x) => x.index === tr.ffIndex); if (!one) return null; bytes = one.bytes; name = one.name;
  }
  if (!bytes) return null;
  const text = S.decodeSubtitle(bytes, undefined, tr.lang); return S.parseCues(text, S.sniffFormat(name, text));
}

/** The plain track now on, drawn per run when its lines mix the scripts (once per track). */
export function watchRuns(mpv: MpvControl, videoPath: () => Promise<string | undefined>): () => void {
  const tried = new Set<number>(); const inFile: InFile = new Map();   // (every text track's bytes: let go with the player)
  return () => void (async () => {
    const raw = mpv.rawSid(); const tr = mpv.tracks().find((x) => x.type === 'sub' && x.id === raw);
    if (!tr || tried.has(tr.id) || !PLAIN.test(tr.codec ?? '')) return; tried.add(tr.id);
    const cues = await cuesOf(tr, await videoPath(), inFile).catch(() => null); if (!cues?.length) return;
    const R = await import('./runAss'); if (!R.mixesScripts(cues) || mpv.rawSid() !== tr.id) return;
    mpv.addRunsFor(R.cuesToRunAss(cues), tr);
  })();
}
