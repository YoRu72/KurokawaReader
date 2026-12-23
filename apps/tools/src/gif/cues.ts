// GIF — what is said there: the video's own subtitles as lines with their times, for «the line spoken here». They are
// drawn as ordinary text layers (draw.ts), so it works the same on a phone, whose ffmpeg need not know subtitles.
// From, in this order: the lines the player handed over with the moment, a subtitle file beside the video, the
// video's own text tracks (only the stretch at hand is read out, so a long episode answers at once).
import type { CaptureIO } from '../capture/io';
import type { GifProject, GifSource } from './project';

export interface Line { start: number; end: number; text: string }
export interface Track { id: string; label: string }
const TEXT_TRACK = /ass|ssa|subrip|srt|webvtt|mov_text|text/i; const AROUND = 45;

/** Lines tidied: no empty ones, no tags, one after another; the same words said at once by two of them kept once. */
export function tidy(lines: Line[]): Line[] {
  const seen = new Set<string>(); return lines.map((l) => ({ start: l.start, end: l.end, text: l.text.replace(/<[^>]*>|\{[^}]*\}/g, '').replace(/[ \t\u00a0]+/g, ' ').split('\n').map((s) => s.trim()).filter(Boolean).join('\n') }))
    .filter((l) => { const k = `${Math.round(l.start * 20)}:${l.text}`; if (!l.text || !(l.end > l.start) || seen.has(k)) return false; seen.add(k); return true; }).sort((a, b) => a.start - b.start || a.end - b.end);
}
/** What is said at a moment: the line on then (the last to begin), else the nearest one within two seconds. */
export function lineAt(lines: Line[], t: number): Line | null {
  const on = lines.filter((l) => t >= l.start - 0.05 && t < l.end); if (on.length) return on[on.length - 1]; let best: Line | null = null, far = 2; for (const l of lines) { const d = t < l.start ? l.start - t : t - l.end; if (d < far) { far = d; best = l; } } return best;
}
/** The lines said within the range, each kept to it. */
export const linesIn = (lines: Line[], p: Pick<GifProject, 'a' | 'b'>): Line[] => lines.filter((l) => l.end > p.a + 0.1 && l.start < p.b - 0.1);
/** An ASS file's spoken lines: signs, songs and drawings left out, unless there is nothing else. */
export async function assLines(ass: string): Promise<Line[]> {
  const { assCues } = await import('../capture/analyze'); const all = assCues(ass.replace(/\\N/g, '\uE000').replace(/\\h/g, ' ')).map((c) => ({ ...c, text: c.text.replace(/\s*\uE000\s*/g, '\n') })); const said = all.filter((c) => !c.sign && !c.karaoke); return tidy(said.length ? said : all.filter((c) => !c.sign));
}
async function fromFile(io: CaptureIO, path: string): Promise<Line[]> {
  const b = await io.read(path); if (!b?.length) return []; const S = await import('../player/subs'); const text = S.decodeSubtitle(b); const e = /\.(\w+)$/.exec(path)?.[1].toLowerCase();
  return e === 'ass' || e === 'ssa' ? assLines(text) : tidy(S.parseCues(text, e === 'vtt' ? 'vtt' : 'srt').map((c) => ({ start: c.start, end: c.end, text: c.text })));
}

/** One video's subtitles, read as they are asked for. */
export class Lines {
  private tracks: Track[] | null = null; private kept = new Map<string, Promise<Line[]>>(); private span = new Map<string, [number, number]>(); /** The track in use. */ track = '';
  constructor(private src: GifSource, private io: CaptureIO, private given: Line[] | null) { if (given?.length) this.track = 'given'; }
  /** Whether a source of this kind can have any. */
  get possible(): boolean { return this.src.kind === 'video' || !!this.given?.length; }
  /** The tracks, once they have been looked for. */
  get known(): Track[] | null { return this.tracks; }
  async list(): Promise<Track[]> {
    if (this.tracks) return this.tracks; const out: Track[] = this.given?.length ? [{ id: 'given', label: '' }] : [];
    if (this.src.kind === 'video' && this.src.path) {
      const path = this.src.path; const dir = path.replace(/[\\/][^\\/]*$/, ''); const base = path.slice(dir.length + 1).replace(/\.[^.]+$/, '').toLowerCase();
      if (dir && dir !== path) for (const n of await this.io.names(dir).catch(() => [])) if (/\.(ass|ssa|srt|vtt)$/i.test(n) && n.toLowerCase().startsWith(base) && out.length < 12) out.push({ id: `file:${this.io.join(dir, n)}`, label: n.slice(base.length).replace(/^\W+/, '') || n });
      const probe = await this.io.probe(path).catch(() => null); for (const s of probe?.subs ?? []) if (TEXT_TRACK.test(s.codec)) out.push({ id: `track:${s.index}`, label: [s.lang, s.title].filter(Boolean).join(' · ') || `#${s.index}` });
    }
    if (!this.track) { const ui = document.documentElement.lang.slice(0, 2); const mine = out.find((x) => new RegExp(`\\b${({ ar: 'ara?|arabic', en: 'eng?|english', ja: 'jpn?|ja|japanese', ko: 'kor?|korean', zh: 'zho?|chi|chinese' } as Record<string, string>)[ui] ?? ui}\\b`, 'i').test(x.label) && !/sign|song/i.test(x.label)); this.track = (mine ?? out.find((x) => !/sign|song/i.test(x.label)) ?? out[0])?.id ?? ''; }
    return (this.tracks = out);
  }
  /** A subtitle file the person chose. */
  add(path: string): void { this.tracks = [...(this.tracks ?? []), { id: `file:${path}`, label: path.split(/[\\/]/).pop() ?? path }]; this.track = `file:${path}`; }
  /** The lines about a stretch of the video, in the track in use. */
  async about(a: number, b: number, job: string): Promise<Line[]> {
    await this.list(); const id = this.track; if (!id) return []; if (id === 'given') return tidy(this.given ?? []);
    const had = this.span.get(id); if (this.kept.has(id) && (id.startsWith('file:') || (had && a >= had[0] && b <= had[1]))) return this.kept.get(id)!;
    const from = Math.max(0, a - AROUND), to = b + AROUND; const q = id.startsWith('file:') ? fromFile(this.io, id.slice(5)) : this.out(Number(id.slice(6)), from, to, job); this.kept.set(id, q); this.span.set(id, [a - AROUND / 2, b + AROUND / 2]); q.catch(() => { if (this.kept.get(id) === q) this.kept.delete(id); }); return q;
  }
  private async out(index: number, from: number, to: number, job: string): Promise<Line[]> {
    const tmp = await this.io.tempBytes('lines.ass', new Uint8Array(0), `gif-${job}`); const dir = tmp.replace(/[\\/][^\\/]*$/, '');
    try {
      // (-copyts: the lines keep the video's own times.)
      const r = await this.io.ff(['-y', '-hide_banner', '-nostdin', '-ss', String(Math.round(from * 1000) / 1000), '-t', String(Math.round((to - from) * 1000) / 1000), '-copyts', '-i', this.src.path!, '-map', `0:${index}`, '-vn', '-an', '-c:s', 'ass', '-f', 'ass', tmp], job);
      if (r.code !== 0) throw new Error((r.log || `ffmpeg ${r.code}`).trim().split('\n').pop()!.slice(0, 200)); const b = await this.io.read(tmp); return b ? await assLines(new TextDecoder().decode(b)) : [];
    } finally { await this.io.dropTemp(dir).catch(() => undefined); }
  }
}
