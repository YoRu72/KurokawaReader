// A name found by how it sounds: «ون بيس» finds One Piece and ㅇㅍㅅ finds 원피스, though nobody stored that spelling.
// Arabic typing is compared by its consonants with the names in Latin and Arabic letters, by the rule people's names have
// (nameAlias.ts); Korean first letters with the first letter of each syllable. It is asked only where the plain words were
// not found, and what it finds stands after what was found by its letters.
//
// How much must fit is measured over 7,835 real names: three consonants begin 137 of them but are two of them whole, so
// three must be the whole name, from four on its beginning is enough, and fewer say nothing.
import { fold } from '../util/arNorm';
import { bones, latinBones, scriptOf } from './nameAlias';

/** The names of a work as they are compared: consonants, and first letters with the places where a word begins. */
export interface Sounds { bones: readonly string[]; firsts: readonly { s: string; at: readonly number[] }[] }
const together = (s: string): string => s.replace(/ /g, '');
const SYLLABLE = /[가-힣]/;
/** Hangul splits by arithmetic: 588 syllables share each first letter, in the order of U+1100…. */
const first = (c: string): string => String.fromCharCode(0x1100 + Math.floor((c.charCodeAt(0) - 0xac00) / 588));

// (The shelf is made anew at every change of the library: a name is listened to once.)
const known = new Map<string, string>();
function bonesOf(name: string): string {
  const had = known.get(name); if (had !== undefined) return had; const s = scriptOf(name), x = s === 'latin' || s === 'arabic' ? together((s === 'latin' ? latinBones : bones)(name)) : '';
  if (known.size > 60_000) known.clear(); known.set(name, x); return x;
}
function firstsOf(names: readonly string[]): Sounds['firsts'] {
  const f = new Map<string, number[]>();
  for (const name of names) if (SYLLABLE.test(name)) { let out = ''; const at: number[] = []; for (const w of fold(name).split(/[^가-힣]+/)) { if (!w) continue; at.push(out.length); for (const c of w) out += first(c); } f.set(out, at); }
  return [...f].map(([s, at]) => ({ s, at }));
}
/** Each half only when it is asked for: Arabic typing never needs the Korean one. */
export function soundsOf(names: readonly string[]): Sounds {
  let b: string[] | undefined, f: Sounds['firsts'] | undefined;
  return { get bones() { return (b ??= [...new Set(names.map(bonesOf).filter((x) => x.length > 2))]); }, get firsts() { return (f ??= firstsOf(names)); } };
}

// (A keyboard joins two first letters typed one after the other into one sign: ㄱ and ㅅ are ㄳ. Folding makes a final of it.)
const PAIRS: Record<string, string> = Object.fromEntries('ㄳ ㄱㅅ|ㄵ ㄴㅈ|ㄶ ㄴㅎ|ㄺ ㄹㄱ|ㄻ ㄹㅁ|ㄼ ㄹㅂ|ㄽ ㄹㅅ|ㄾ ㄹㅌ|ㄿ ㄹㅍ|ㅀ ㄹㅎ|ㅄ ㅂㅅ'.split('|').map((x) => { const [a, b] = x.split(' '); return [fold(a), fold(b)]; }));
/** What was typed, as something to be listened for; null when it is too little, or of letters that are not compared. */
export function heard(typed: string): ((s: Sounds) => boolean) | null {
  const q = fold(typed); if (!q) return null;
  const jamo = [...together(q)].map((c) => PAIRS[c] ?? c).join('');
  if (/^[ᄀ-ᄒ]+$/.test(jamo)) return jamo.length < 2 ? null : (s) => s.firsts.some((x) => x.at.some((i) => x.s.startsWith(jamo, i)));
  if (scriptOf(q) !== 'arabic') return null;
  const b = together(bones(q)); if (b.length < 3) return null;
  return b.length === 3 ? (s) => s.bones.includes(b) : (s) => s.bones.some((x) => x.startsWith(b));
}
