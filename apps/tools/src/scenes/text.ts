// Scene search: the words spoken in the episodes on this device, found in their subtitles. A track is kept as its lines'
// times and text, and the same lines folded (letter case, accents, Arabic vowels and alef forms, digits — util/arNorm)
// in one string, so a word is looked for in a whole episode at once. Pure (tests/newideas.cjs).
import { fold } from '../util/arNorm';

export interface SceneTrack { name: string; lang?: string; /** start, end, start, end… in seconds. */ at: number[]; text: string[]; /** The lines folded, one a line. */ hay: string }
export interface SceneEp { id: string; tracks: SceneTrack[] }
export interface SceneHit { id: string; start: number; end: number; text: string; lang?: string; /** The same moment in another of the file's languages. */ other?: string; score: number }

const one = (s: string): string => s.replace(/\{[^}]*\}/g, '').replace(/<[^>]*>/g, '').replace(/\\[Nnh]/g, ' ').replace(/[♪♫♬]+/g, ' ').replace(/\s+/g, ' ').trim();
/** The lines of a track: karaoke's copies (the same text again within a moment) kept once, signs of one letter dropped. */
export function trackOf(cues: { start: number; end: number; text: string }[], name: string, lang?: string): SceneTrack {
  const at: number[] = []; const text: string[] = []; const last = new Map<string, number>();
  for (const c of cues) {
    const s = one(c.text); if (s.length < 2) continue;
    const i = last.get(s); if (i !== undefined && c.start - at[i * 2 + 1] < 0.35) { at[i * 2 + 1] = Math.max(at[i * 2 + 1], round(c.end)); continue; }
    last.set(s, text.length); text.push(s); at.push(round(c.start), round(c.end));
  }
  return { name, lang, at, text, hay: text.map((x) => fold(x).replace(/\n/g, ' ')).join('\n') };
}
const round = (x: number): number => Math.round(x * 100) / 100;

export interface SceneQuery { /** Words inside quotes (or the whole, when quoted): together, in this order. */ phrases: string[]; words: string[] }
export function parseQuery(q: string): SceneQuery {
  const phrases: string[] = [];
  const rest = q.replace(/[«"“”]([^«»"“”]+)[»"“”]/g, (_, p: string) => { const f = fold(p); if (f) phrases.push(f); return ' '; });
  const words = [...new Set(fold(rest).split(/[^\p{L}\p{M}\p{N}']+/u).filter((w) => w && !/^'+$/.test(w)))];
  return { phrases, words };
}
export const emptyQuery = (q: SceneQuery): boolean => !q.phrases.length && !q.words.length;
/** A question worth asking: two letters at least, or one CJK character. */
export const askable = (q: SceneQuery): boolean => [...q.phrases, ...q.words].some((w) => w.length > 1 || /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(w));

const letter = /[\p{L}\p{M}\p{N}]/u; const cjk = /[\u3040-\u30ff\u3400-\u9fff]/;
/** 2: a word of its own; 1: inside a word; 0: not there. */
function hasWord(line: string, w: string): 0 | 1 | 2 {
  let best: 0 | 1 = 0;
  for (let i = line.indexOf(w); i >= 0; i = line.indexOf(w, i + 1)) { const a = line[i - 1]; const b = line[i + w.length]; if (cjk.test(w) || ((!a || !letter.test(a)) && (!b || !letter.test(b)))) return 2; best = 1; }
  return best;
}
/** How well a folded line (with the one after it, a sentence often runs over two) answers; 0 when a word is missing. */
export function lineScore(line: string, next: string, q: SceneQuery): number {
  const two = next ? `${line} ${next}` : line; let score = 0; let here = 0;
  for (const p of q.phrases) { if (line.includes(p)) { score += 60; here++; } else if (two.includes(p) && !next.includes(p)) { score += 45; here++; } else return 0; }
  for (const w of q.words) { const a = hasWord(line, w); if (a) { score += a === 2 ? 20 : 8; here++; } else { const b = hasWord(next, w); if (!b) return 0; score += b === 2 ? 6 : 2; } }
  if (!here) return 0;
  if (q.words.length > 1 && line.includes(q.words.join(' '))) score += 40;
  return score + Math.max(0, 12 - line.length / 12);
}

/** One episode's scenes that answer, the best first, `EACH` at most (a common word is in hundreds of its lines). One moment
 *  said in two of the file's languages is one result. */
const EACH = 80; const SLOT = 4;
export function searchEp(ep: SceneEp, q: SceneQuery): SceneHit[] {
  // (The longest word is the rarest: only lines that hold it are looked at — or the line before one, for a sentence over two.)
  const key = [...q.phrases.map((p) => p.split(' ').sort((a, b) => b.length - a.length)[0]), ...q.words].sort((a, b) => b.length - a.length)[0]; const mine: SceneHit[] = [];
  for (const tr of ep.tracks) {
    if (!tr.hay.includes(key)) continue;
    const lines = tr.hay.split('\n'); let looked = -1;
    for (let i = 0; i < lines.length; i++) {
      if (!lines[i].includes(key)) continue;
      for (let j = Math.max(looked + 1, i - 1); j <= i; j++) {
        looked = j; const close = lines[j + 1] !== undefined && tr.at[(j + 1) * 2] - tr.at[j * 2 + 1] < 3; const score = lineScore(lines[j], close ? lines[j + 1] : '', q); if (!score) continue;
        const both = close && lineScore(lines[j], '', q) === 0;
        mine.push({ id: ep.id, start: tr.at[j * 2], end: both ? tr.at[(j + 1) * 2 + 1] : tr.at[j * 2 + 1], text: both ? `${tr.text[j]} ${tr.text[j + 1]}` : tr.text[j], lang: tr.lang, score });
      }
    }
  }
  mine.sort((a, b) => b.score - a.score || a.start - b.start);
  // (Those kept, by the seconds they stand on: a result is held against its neighbours only, not against all.)
  const kept: SceneHit[] = []; const near = new Map<number, SceneHit[]>(); const slots = (x: SceneHit): number[] => { const out = []; for (let k = Math.floor((x.start - 1.2) / SLOT); k <= Math.floor(Math.min(x.end, x.start + 60) / SLOT); k++) out.push(k); return out; };
  for (const x of mine) {
    const at = slots(x); if (at.some((k) => near.get(k)?.some((y) => Math.abs(y.start - x.start) < 1.2 || (x.start < y.end && y.start < x.end)))) continue;
    kept.push(x); if (kept.length >= EACH) break; for (const k of at) { const l = near.get(k); if (l) l.push(x); else near.set(k, [x]); }
  }
  return kept;
}
/** The episodes' results as one list, the best first; at the same score as the episodes are given, then by time. */
export function rankHits(eps: SceneEp[], found: (id: string) => SceneHit[] | undefined, limit = 400): SceneHit[] {
  const order = new Map(eps.map((e, i) => [e.id, i])); const byId = new Map(eps.map((e) => [e.id, e]));
  return eps.flatMap((e) => found(e.id) ?? []).sort((a, b) => b.score - a.score || order.get(a.id)! - order.get(b.id)! || a.start - b.start).slice(0, limit)
    .map((x) => { const other = otherLine(byId.get(x.id)!, x); return other ? { ...x, other } : x; });
}
export function searchScenes(eps: SceneEp[], query: string, limit = 400): SceneHit[] {
  const q = parseQuery(query); if (!askable(q)) return [];
  const found = new Map(eps.map((e) => [e.id, searchEp(e, q)])); return rankHits(eps, (id) => found.get(id), limit);
}
/** What the file's other language says at that moment. */
function otherLine(ep: SceneEp, x: SceneHit): string | undefined {
  for (const tr of ep.tracks) { if (tr.lang === x.lang) continue; const mid = (x.start + x.end) / 2; const i = lineAt(tr, mid); if (i >= 0) return tr.text[i]; }
  return undefined;
}
/** The line on screen at `t`, or -1. */
export function lineAt(tr: SceneTrack, t: number): number {
  let lo = 0, hi = tr.text.length - 1, hit = -1;
  while (lo <= hi) { const m = (lo + hi) >> 1; if (tr.at[m * 2] <= t) { hit = m; lo = m + 1; } else hi = m - 1; }
  for (let i = hit; i >= 0 && i > hit - 4; i--) if (tr.at[i * 2 + 1] >= t) return i;
  return -1;
}
/** The lines in a stretch, for a clip's subtitles. */
export const linesIn = (tr: SceneTrack, a: number, b: number): { start: number; end: number; text: string }[] => { const out = []; for (let i = 0; i < tr.text.length; i++) if (tr.at[i * 2 + 1] > a && tr.at[i * 2] < b) out.push({ start: tr.at[i * 2], end: tr.at[i * 2 + 1], text: tr.text[i] }); return out; };
/** A clip round a line: from just before it to just after, long enough to be worth sharing. */
export function clipRange(start: number, end: number, duration: number, min = 4): [number, number] {
  let a = Math.max(0, start - 0.6); let b = end + 0.8; if (b - a < min) { const more = (min - (b - a)) / 2; a = Math.max(0, a - more); b = Math.max(b + more, a + min); }
  return duration ? [Math.min(a, Math.max(0, duration - 0.5)), Math.min(b, duration)] : [a, b];
}

/** A line cut into its found and other parts, as written (the words found lit). */
export function litParts(text: string, query: string): [string, boolean][] {
  const q = parseQuery(query); const want = [...q.phrases.flatMap((p) => p.split(' ')), ...q.words].filter(Boolean).sort((a, b) => b.length - a.length);
  const out: [string, boolean][] = []; const put = (s: string, on: boolean) => { if (!s) return; const l = out[out.length - 1]; if (l && l[1] === on) l[0] += s; else out.push([s, on]); };
  let i = 0;
  for (const m of text.matchAll(/[\p{L}\p{M}\p{N}']+/gu)) {
    put(text.slice(i, m.index), false); const w = m[0]; i = m.index! + w.length; const f = fold(w); const hit = want.find((x) => f.includes(x));
    if (!hit) put(w, false);
    // (The part of the word found, when folding kept its length; else the whole word.)
    // (An Arabic word is lit whole: its letters join.)
    else if (f.length === w.length && f !== hit && !/[\u0600-\u06ff]/.test(w)) { const k = f.indexOf(hit); put(w.slice(0, k), false); put(w.slice(k, k + hit.length), true); put(w.slice(k + hit.length), false); } else put(w, true);
  }
  put(text.slice(i), false); return out;
}
