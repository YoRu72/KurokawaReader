// Parts of a video: times typed and shown, chapters ticked, and what SponsorBlock would take out. Each part is a download of
// its own with its times in its name — cut in one job, yt-dlp gave every part the same name and wrote only the first. Pure
// but for the one question to SponsorBlock (tests/videocut.cjs).
import type { Mark } from '../video/ytdlp';

/** «1:02:03», «2:30», «90», «1.5» → seconds; null when it is none. */
export function parseTime(s: string): number | null {
  const v = s.trim().replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x6f0)); if (!/^\d+(?::[0-5]?\d){0,2}(?:\.\d{1,3})?$/.test(v)) return null;
  return v.split(':').reduce((n, x) => n * 60 + Number(x), 0);
}
/** Seconds as a player shows them: «1:02:03», «2:30» (tenths only when there are). */
export function clock(sec: number, long = sec >= 3600): string {
  const n = Math.max(0, Math.round(sec * 10) / 10); const w = Math.floor(n); const p = (x: number) => String(x).padStart(2, '0'); const tenth = Math.round((n - w) * 10);
  return `${long ? `${Math.floor(w / 3600)}:${p(Math.floor(w / 60) % 60)}` : Math.floor(w / 60)}:${p(w % 60)}${tenth ? `.${tenth}` : ''}`;
}
export interface Part { start: number; end: number; /** What it is called in its file's name. */ name: string }
/** (No «:» in a file's name: «1.30-2.45».) */
const inName = (sec: number) => clock(sec).replace(/:/g, '.');
export const partOf = (start: number, end: number): Part => ({ start, end, name: `${inName(start)}-${inName(end)}` });
export const partsOfMarks = (marks: Mark[], on: ReadonlySet<number>): Part[] => marks.flatMap((m, i) => (on.has(i) ? [{ start: m.start, end: m.end, name: `${String(i + 1).padStart(marks.length > 99 ? 3 : 2, '0')} ${m.title}` }] : []));
export const sectionOf = (p: Part): string => `${clock(p.start)}-${clock(p.end)}`;
export const lengthOf = (ps: { start: number; end: number }[]): number => ps.reduce((n, p) => n + Math.max(0, p.end - p.start), 0);

/* ---------- what will be left out ---------- */
export interface Segment { start: number; end: number; cat: string }
/** Overlapping ones counted once. */
export function union(xs: Segment[]): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = []; for (const x of [...xs].filter((s) => s.end > s.start).sort((a, b) => a.start - b.start)) { const l = out[out.length - 1]; if (l && x.start <= l.end) l.end = Math.max(l.end, x.end); else out.push({ start: x.start, end: x.end }); }
  return out;
}
export const removed = (xs: Segment[], cats: readonly string[]): number => lengthOf(union(xs.filter((s) => cats.includes(s.cat))));
/** SponsorBlock's answer for one video (it is asked for a group of videos by the first letters of a hash, never for the one). */
export function readSegments(json: unknown, id: string): Segment[] {
  const me = (Array.isArray(json) ? json : []).find((x: { videoID?: string }) => x?.videoID === id) as { segments?: { segment?: number[]; category?: string; actionType?: string }[] } | undefined;
  return (me?.segments ?? []).flatMap((s) => (Array.isArray(s.segment) && s.segment.length === 2 && s.segment.every((n) => typeof n === 'number') && (s.actionType ?? 'skip') === 'skip' ? [{ start: s.segment[0], end: s.segment[1], cat: String(s.category ?? '') }] : []));
}
const kept = new Map<string, Promise<Segment[]>>();
export function segmentsOf(id: string, cats: readonly string[]): Promise<Segment[]> {
  const had = kept.get(id); if (had) return had;
  const p = (async () => {
    const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(id)))].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 4);
    const { request } = await import('../http'); const r = await request(`https://sponsor.ajay.app/api/skipSegments/${sum}?categories=${encodeURIComponent(JSON.stringify(cats))}`, { timeoutMs: 12000, maxBytes: 4_000_000 });
    if (r.status === 404) return []; if (r.status !== 200) throw new Error(`HTTP ${r.status}`); return readSegments(JSON.parse(r.body), id);
  })();
  kept.set(id, p); p.catch(() => kept.delete(id)); return p;
}
