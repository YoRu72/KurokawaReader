import { fold } from '../util/arNorm';
import { bones, latinBones, scriptOf } from './nameAlias';

export interface Sounds { bones: readonly string[]; firsts: readonly { s: string; at: readonly number[] }[] }
const together = (s: string): string => s.replace(/ /g, '');
const SYLLABLE = /[가-힣]/;
const first = (c: string): string => String.fromCharCode(0x1100 + Math.floor((c.charCodeAt(0) - 0xac00) / 588));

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
export function soundsOf(names: readonly string[]): Sounds {
  let b: string[] | undefined, f: Sounds['firsts'] | undefined;
  return { get bones() { return (b ??= [...new Set(names.map(bonesOf).filter((x) => x.length > 2))]); }, get firsts() { return (f ??= firstsOf(names)); } };
}

const PAIRS: Record<string, string> = Object.fromEntries('ㄳ ㄱㅅ|ㄵ ㄴㅈ|ㄶ ㄴㅎ|ㄺ ㄹㄱ|ㄻ ㄹㅁ|ㄼ ㄹㅂ|ㄽ ㄹㅅ|ㄾ ㄹㅌ|ㄿ ㄹㅍ|ㅀ ㄹㅎ|ㅄ ㅂㅅ'.split('|').map((x) => { const [a, b] = x.split(' '); return [fold(a), fold(b)]; }));
export function heard(typed: string): ((s: Sounds) => boolean) | null {
  const q = fold(typed); if (!q) return null;
  const jamo = [...together(q)].map((c) => PAIRS[c] ?? c).join('');
  if (/^[ᄀ-ᄒ]+$/.test(jamo)) return jamo.length < 2 ? null : (s) => s.firsts.some((x) => x.at.some((i) => x.s.startsWith(jamo, i)));
  if (scriptOf(q) !== 'arabic') return null;
  const b = together(bones(q)); if (b.length < 3) return null;
  return b.length === 3 ? (s) => s.bones.includes(b) : (s) => s.bones.some((x) => x.startsWith(b));
}
