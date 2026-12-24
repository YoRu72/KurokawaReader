// What the Files search asks (pure; the page is views/filesFind.ts): the words typed and the filters as one question to
// the file index, the same filters for an answer that came from walking the folders instead, and which letters of a name
// the words matched — found in the folded name (case, accents, Arabic forms), marked in the real one.
import { fold } from '../util/arNorm';

export interface Find { text: string; /** Only in this folder; '' looks everywhere. */ under: string; kind: string; size: string; date: string; sort: FindSort; desc: boolean }
export type FindSort = 'best' | 'name' | 'date' | 'size';
export interface Found { name: string; path: string; dir: boolean; size: number; mtime: number; ext?: string }
export const freshFind = (under = ''): Find => ({ text: '', under, kind: 'any', size: 'any', date: 'any', sort: 'best', desc: false });

const MB = 1 << 20, GB = 1 << 30, DAY = 86_400_000;
export const FIND_KINDS = ['folder', 'image', 'video', 'audio', 'doc', 'archive', 'apk'] as const;
/** Smallest and largest, in bytes, both counted in. */
export const FIND_SIZES: Record<string, [number, number]> = { small: [0, MB - 1], mid: [MB, 100 * MB], large: [100 * MB, GB], huge: [GB + 1, Infinity] };
export const FIND_DATES = ['today', 'week', 'month', 'year', 'older'] as const;
/** The dates a choice covers, in ms: from and until, both counted in. */
export function dateSpan(key: string, now: number): [number, number] {
  const day0 = (() => { const d = new Date(now); d.setHours(0, 0, 0, 0); return d.getTime(); })();
  switch (key) { case 'today': return [day0, Infinity]; case 'week': return [day0 - 6 * DAY, Infinity]; case 'month': return [day0 - 29 * DAY, Infinity]; case 'year': return [day0 - 364 * DAY, Infinity]; case 'older': return [-Infinity, day0 - 364 * DAY - 1]; default: return [-Infinity, Infinity]; }
}
/** Nothing typed and nothing filtered: there is no question yet. */
export const noQuestion = (f: Find): boolean => !f.text.trim() && f.kind === 'any' && f.size === 'any' && f.date === 'any';
export const filtersOn = (f: Find): number => [f.kind, f.size, f.date].filter((x) => x !== 'any').length;

/** The question as the index takes it (core/kt-core fileindex/ask.rs). */
export function indexAsk(f: Find, hidden: boolean, limit: number, now: number): Record<string, unknown> {
  const q: Record<string, unknown> = { text: f.text.trim(), hidden, limit };
  if (f.under) q.under = f.under;
  if (f.kind !== 'any') q.kinds = [f.kind];
  const s = FIND_SIZES[f.size]; if (s) { q.sizeMin = s[0]; if (Number.isFinite(s[1])) q.sizeMax = s[1]; if (f.kind === 'any') q.kinds = ['image', 'video', 'audio', 'doc', 'archive', 'other']; } // (a folder has no size of its own)
  const [a, b] = dateSpan(f.date, now); if (Number.isFinite(a)) q.after = a; if (Number.isFinite(b)) q.before = b;
  // (Nothing typed: «best» has nothing to go by — the newest first.)
  const best = f.sort === 'best' && !f.text.trim(); if (best) { q.sort = 'date'; q.desc = true; } else if (f.sort !== 'best') { q.sort = f.sort; q.desc = f.desc; }
  return q;
}

const KIND_EXT: Record<string, RegExp> = { image: /^(jpe?g|png|gif|webp|bmp|heic|heif|hif|avif|svg|tiff?|jfif|apng)$/, audio: /^(mp3|m4a|flac|ogg|opus|wav|aac|wma)$/, video: /^(mp4|mkv|webm|m4v|mov|avi|ts|m2ts|mts|flv|wmv|3gp)$/, doc: /^(pdf|epub|mobi|azw3?|docx?|xlsx?|pptx?|txt|md|rtf|odt|cbz|cbr)$/, archive: /^(zip|7z|rar|tar|gz|tgz|xz|bz2|zst|lz4|iso|001)$/, apk: /^(apk|apks|xapk|apkm)$/ };
const extOf = (e: Found): string => (e.ext ?? (e.name.includes('.') ? e.name.split('.').pop() ?? '' : '')).toLowerCase();
/** Whether an item found by walking the folders passes the filters (the words were the walk's own). */
export function passes(f: Find, e: Found, now: number): boolean {
  if (f.kind === 'folder' ? !e.dir : f.kind !== 'any' && (e.dir || !KIND_EXT[f.kind]?.test(extOf(e)))) return false;
  const s = FIND_SIZES[f.size]; if (s && (e.dir || e.size < s[0] || e.size > s[1])) return false;
  if (f.date !== 'any') { const [a, b] = dateSpan(f.date, now); if (e.mtime < a || e.mtime > b) return false; }
  return true;
}
/** How well a folded name matches: the whole name, the name without its extension, its start, a word's start, anywhere. */
export function rank(name: string, text: string): number {
  const n = fold(name), q = fold(text); if (!q) return 5; if (n === q || n.replace(/\.[^.]+$/, '') === q) return 0; const i = n.indexOf(q); if (i === 0) return 1; if (i > 0) return /[\s._\-([]/.test(n[i - 1]) ? 2 : 3; return 4;
}
export function sortFound<E extends Found>(f: Find, list: E[]): E[] {
  const col = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }); const name = (a: E, b: E) => col.compare(a.name, b.name); const dir = f.desc ? -1 : 1;
  if (f.sort === 'best') { if (!f.text.trim()) return list.sort((a, b) => b.mtime - a.mtime); const r = new Map(list.map((e) => [e, rank(e.name, f.text)])); return list.sort((a, b) => r.get(a)! - r.get(b)! || a.name.length - b.name.length || name(a, b)); }
  return list.sort((a, b) => dir * (f.sort === 'date' ? a.mtime - b.mtime : f.sort === 'size' ? a.size - b.size : 0) || dir * name(a, b));
}

/** The words of a question that can be seen in a name: not «path:», «ext:», «-word»; a wildcard's literal parts. */
export function markWords(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(/"([^"]+)"|(\S+)/g)) { const w = m[1] ?? m[2] ?? ''; if (!w || (m[2] && (/^-/.test(w) || /^[a-z]+:/i.test(w) || /[/\\]/.test(w)))) continue; for (const x of w.split(/[*?]+/)) { const y = fold(x); if (y) out.push(y); } }
  return [...new Set(out)].sort((a, b) => b.length - a.length);
}
/** A name in parts, each matched or not. */
export function marked(name: string, words: string[]): [string, boolean][] {
  if (!words.length || !name) return [[name, false]];
  // (Each letter folded on its own with the place it came from: folding can drop a letter — a vowel mark — or make two.)
  let low = ''; const from: number[] = []; let i = 0;
  for (const ch of name) { const f = /\s/.test(ch) ? ' ' : fold(ch); for (let k = 0; k < f.length; k++) from.push(i); low += f; i += ch.length; }
  const on = new Uint8Array(name.length + 1);
  for (const w of words) for (let at = low.indexOf(w); at >= 0; at = low.indexOf(w, at + w.length)) { const a = from[at], b = at + w.length < from.length ? from[at + w.length] : name.length; on.fill(1, a, b); }
  const parts: [string, boolean][] = []; let a = 0;
  for (let b = 1; b <= name.length; b++) if (b === name.length || on[b] !== on[a]) { parts.push([name.slice(a, b), !!on[a]]); a = b; }
  return parts;
}
/** The words looked for lately, the latest first; a longer word typed on from the last one takes its place. */
export function keepSearch(list: string[], text: string, most = 12): string[] {
  const w = text.trim(); if (w.length < 2) return list; const rest = list.filter((x) => x !== w); if (rest[0] && fold(w).startsWith(fold(rest[0]))) rest.shift(); return [w, ...rest].slice(0, most);
}
