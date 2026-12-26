export interface NamedChapter { name: string; number?: number | string | null; volume?: string | null }
export type NumberFrom = 'source' | 'name' | 'filled' | 'between' | 'prologue';
export interface ChapterNumbering {
  volume: string | null;
  chapter: string | null;
  how: NumberFrom | null;
}
export interface Recognized { value: number; letter?: string; how: NumberFrom }

const NUM = '([0-9]+)(\\.[0-9]+)?(\\.?[a-z]+)?';
const basic = new RegExp(`(?<=ch\\.) *${NUM}`);
const number = new RegExp(NUM), numbers = new RegExp(NUM, 'g');
const unwanted = /\b(?:ver|version)[^a-z]?[0-9]+/g;
const unwantedWhiteSpace = /\s(?=extra|special|omake)/g;
const VOLUME = '\\b(?:(?:vol(?:ume)?|season)[^a-z0-9]? *|[vs]\\.?)([0-9]+(?:\\.[0-9]+)?)\\b';
const volume = new RegExp(VOLUME), volumes_ = new RegExp(VOLUME, 'g');
const part = /\bpart\.? *([0-9]+|i{1,3}|iv|vi{0,3}|ix|x)\b/;
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x'];
const ANY = '[0-9]+(?:\\.[0-9]+)?';
const chapterPrefix = /(?:\b(?:ch|chap|chapter|ep|episode)\.? *|#)$/;
export const BONUS = 'extras?|bonus(?:es)?|omakes?|specials?|side[ -]?stor(?:y|ies)|afterwords?|interludes?';
export const bonus = new RegExp(`(?<![\\p{L}\\p{M}])(?:${BONUS})(?![\\p{L}\\p{M}])`, 'u');
export const prologue = /\b(?:prologue|one.?shot|pilot)\b/;
const GIVEN = /^-?\d+(?:\.\d+)?[a-z]?$/;

const format = (v: number): string => String(Math.round(v * 1000) / 1000);
const text = (r: Recognized): string => format(r.value) + (r.letter ?? '');
const known = (v: number): boolean => v === -2 || v > -1;

export function toDouble(n: string): number {
  const letter = /[a-z]$/.exec(n)?.[0]; const v = Number(letter ? n.slice(0, -1) : n);
  const tenths = letter ? letter.charCodeAt(0) - 96 : 99;
  return tenths < 10 && !n.includes('.') ? v + tenths / 10 : v;
}
export function fromDouble(v: number): string | null { return Number.isFinite(v) && known(v) ? format(v) : null; }

function given(c: NamedChapter): Recognized | null {
  const s = typeof c.number === 'number' ? fromDouble(c.number) : c.number && GIVEN.test(c.number) && known(toDouble(c.number)) ? c.number : null;
  if (s == null) return null;
  const letter = /[a-z]$/.exec(s)?.[0]; return { value: Number(letter ? s.slice(0, -1) : s), ...(letter ? { letter } : {}), how: 'source' };
}

export function parseChapterNumbers(mangaTitle: string, chapters: readonly NamedChapter[]): ChapterNumbering[] {
  const title = mangaTitle.toLowerCase();
  const names = chapters.map((c) => (title ? c.name.toLowerCase().split(title).join('') : c.name.toLowerCase()));
  const fromSource = chapters.map(given);
  const shared = findSharedNumbers(names, fromSource);
  const found = chapters.map((_, i) => fromSource[i] ?? parseName(removeRanges(names[i], shared[i])));
  const sourceVolumes = chapters.map((c) => (c.volume && GIVEN.test(c.volume) ? c.volume : null));
  const vols = chapters.map((_, i) => { const s = sourceVolumes[i]; if (s != null) return toDouble(s); const m = volume.exec(names[i]); return m ? Number(m[1]) : null; });
  fillChapterNumbers(names, found, vols);
  return chapters.map((_, i) => { const f = found[i], v = vols[i]; return { volume: sourceVolumes[i] ?? (v == null ? null : format(v)), chapter: f ? text(f) : null, how: f ? f.how : null }; });
}

type Range = [start: number, end: number];
const removeRanges = (name: string, ranges: Range[]): string => [...ranges].sort((a, b) => b[0] - a[0]).reduce((s, [a, b]) => s.slice(0, a) + ' ' + s.slice(b), name);

function findSharedNumbers(names: string[], fromSource: (Recognized | null)[]): Range[][] {
  const any = new RegExp(ANY, 'g'); const out: Range[][] = names.map(() => []);
  const at = names.map((n) => [...n.matchAll(any)].map((m) => ({ value: m[0], range: [m.index, m.index + m[0].length] as Range })));
  const groups = new Map<string, number[]>();
  names.forEach((n, i) => { if (fromSource[i]) return; const k = n.replace(any, '#'); const g = groups.get(k); if (g) g.push(i); else groups.set(k, [i]); });
  for (const group of groups.values()) {
    if (group.length < 3) continue;
    const first = at[group[0]]; const same = first.map((x, slot) => group.every((i) => at[i][slot].value === x.value));
    if (same.every(Boolean)) continue;
    const drop = first.map((_, slot) => slot).filter((slot) => same[slot] && !chapterPrefix.test(names[group[0]].slice(0, first[slot].range[0])));
    for (const i of group) out[i] = drop.map((slot) => at[i][slot].range);
  }
  return out;
}

function fillChapterNumbers(names: string[], nums: (Recognized | null)[], vols: (number | null)[]): void {
  for (let start = 0; start < nums.length;) {
    if (nums[start]) { start++; continue; }
    let end = start; while (end < nums.length && !nums[end]) end++;
    const run = Array.from({ length: end - start }, (_, i) => start + i), last = end - 1;
    start = end;
    const at = (i: number): Recognized | null => { const n = nums[i]; return n && n.value >= 0 ? n : null; };
    const newer = at(run[0] - 1), older = at(last + 1), olderVolume = vols[last + 1] ?? null;
    const within = run.every((i) => vols[i] == null || vols[i] === olderVolume);
    const bonuses = run.filter((i) => bonus.test(names[i])).length;
    if (newer && older) {
      if (newer.value <= older.value || (vols[run[0] - 1] ?? null) !== olderVolume || !within) continue;
      const whole = [newer, older].every((r) => !r.letter && r.value % 1 === 0);
      if (!bonuses && whole && newer.value - older.value - 1 === run.length) for (const i of run) nums[i] = { value: older.value + (last + 1 - i), how: 'filled' };
      else fillBetween(nums, run, older.value, Math.min(newer.value, Math.floor(older.value) + 1));
    } else if (older) {
      if (bonuses < run.length || !within) continue;
      fillBetween(nums, run, older.value, Math.floor(older.value) + 1);
    } else if (newer && newer.value > 0) {
      for (const i of run) if (prologue.test(names[i])) { nums[i] = { value: 0, how: 'prologue' }; if (vols[i] == null && vols[run[0] - 1] != null) vols[i] = 0; }
    }
  }
}
function fillBetween(nums: (Recognized | null)[], run: number[], lower: number, upper: number): void {
  const tenths = [5, 6, 7, 8, 9].map((t) => Math.floor(lower) + t / 10).filter((v) => v > lower && v < upper); const last = run[run.length - 1];
  if (tenths.length >= run.length) { [...run].reverse().forEach((i, k) => { nums[i] = { value: Math.round(tenths[k] * 10) / 10, how: 'between' }; }); return; }
  const step = (upper - lower) / (run.length + 1);
  for (const i of run) nums[i] = { value: Math.round((lower + step * (last + 1 - i)) * 1000) / 1000, how: 'between' };
}

export function parseName(name: string): Recognized | null {
  const rest = name.replace(volumes_, ' '); const m = part.exec(rest);
  if (m) {
    const n = /^\d+$/.test(m[1]) ? Number(m[1]) : ROMAN.indexOf(m[1]) + 1;
    if (n >= 1 && n <= 26) {
      const r = parseNumber(rest.slice(0, m.index) + rest.slice(m.index + m[0].length));
      if (r) return r.letter ? r : { ...r, letter: String.fromCharCode(96 + n) };
    }
  }
  return parseNumber(rest);
}
function parseNumber(name: string): Recognized | null {
  const clean = name.trim().replace(/,/g, '.').replace(/-/g, '.').replace(unwantedWhiteSpace, '');
  const all = [...clean.matchAll(numbers)];
  if (all.length > 1) { const s = clean.replace(unwanted, ''); const m = basic.exec(s) ?? number.exec(s); if (m) return recognize(m); }
  return all[0] ? recognize(all[0]) : null;
}
function recognize(m: RegExpExecArray | RegExpMatchArray): Recognized {
  const alpha = m[3] ?? ''; const value = Number(m[1]) + (m[2] ? Number('0' + m[2]) : 0);
  if (!m[2]) for (const [w, add] of [['extra', 0.99], ['omake', 0.98], ['special', 0.97]] as const) if (alpha.includes(w)) return { value: value + add, how: 'name' };
  const l = alpha.replace(/^\.+/, '');
  return { value, ...(/^[a-i]$/.test(l) ? { letter: l } : {}), how: 'name' };
}

export function missingChaptersCount(all: readonly number[]): number {
  const ns = [...new Set(all.filter((n) => n !== -1).map(Math.trunc))].sort((a, b) => a - b);
  let missing = 0, prev = 0; for (const n of ns) { if (n > prev + 1) missing += n - prev - 1; prev = n; }
  return missing;
}
export function chapterGap(higher: number | null | undefined, lower: number | null | undefined): number {
  return higher == null || lower == null || higher < 0 || lower < 0 ? 0 : Math.floor(higher) - Math.floor(lower) - 1;
}
