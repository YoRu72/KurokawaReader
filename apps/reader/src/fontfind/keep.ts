// A font kept among the reader's own: its files read for what they are (their real name, their weights, the scripts they
// draw), a damaged one said and not taken, the same file never kept twice, further faces of a family joined to it. The
// four faces a page is set in are kept — upright and slanted, regular and bold —, not a family's twenty.
import { db, uid } from '../db';
import { allFaces, facesSync, fontsSync, listFonts, noteFont, putFonts, type CustomFont, type FontScript } from '../fonts';
import { factsOf, isBroken, type FontFacts } from '../../../../shared/font-ts/facts';
import { readable } from '../../../../shared/font-ts/offered';
import { isBlocked, normFamily } from '../../../../shared/font-ts/normalise';
import { isWebFont, toSfnt } from '../../../../shared/font-ts/webfont';
import { sha256 } from '../../../../shared/font-ts/store';
import type { Tried } from '../../../../shared/font-ts/tryout';

export interface FontFile { name: string; bytes: Uint8Array; facts?: FontFacts }
export interface KeepNote { family?: string; from?: string; licence?: string; licenceKind?: string; script?: FontScript }
export type KeepResult = { state: 'saved' | 'present'; font: CustomFont } | { state: 'broken' };

/** The Reader's three lists a font serves, by the scripts it draws whole. */
export function handsOf(scripts: string[]): FontScript[] {
  const out: FontScript[] = []; if (scripts.includes('latin') || scripts.includes('cyrillic') || scripts.includes('greek')) out.push('latin');
  if (scripts.includes('arabic')) out.push('arabic'); if (scripts.some((s) => s === 'kana' || s === 'han' || s === 'hangul')) out.push('cjk'); return out;
}
/** The list it belongs to first: what it was made for (nearly every font has Latin letters too). */
export const mainHand = (scripts: string[]): FontScript => { const h = handsOf(scripts); return h.includes('cjk') ? 'cjk' : h.includes('arabic') ? 'arabic' : 'latin'; };
export const wholeScripts = (f: FontFacts): string[] => f.scripts.filter((s) => s.whole).map((s) => s.script);
/** A file's facts (a web font's read from the plain file it was made from), and that plain file. */
export async function readFont(bytes: Uint8Array): Promise<{ facts: FontFacts; bytes: Uint8Array }> {
  const plain = isWebFont(bytes) ? await toSfnt(bytes).catch(() => null) : bytes; return { facts: factsOf(plain ?? new Uint8Array()), bytes: plain ?? bytes };
}
/** At most four: for upright and for slanted, the ones nearest 400 and 700 (a variable font is both). */
export function pickFaces<T extends { facts: FontFacts }>(files: T[]): T[] {
  const out: T[] = [];
  for (const slant of [false, true]) {
    const l = files.filter((f) => f.facts.italic === slant); if (!l.length) continue; const v = l.find((f) => f.facts.weights); if (v) { out.push(v); continue; }
    const near = (w: number): T => [...l].sort((a, b) => Math.abs(a.facts.weight - w) - Math.abs(b.facts.weight - w))[0]; const reg = near(400), bold = near(700); out.push(reg); if (bold !== reg && bold.facts.weight - reg.facts.weight >= 200) out.push(bold);
  }
  return out;
}
/** The faces a set of files split by script comes in are one face each: all of the chosen weights are kept (an open
 *  catalogue gives Arabic letters and Latin ones apart). */
function chosen(files: (FontFile & { facts: FontFacts })[]): (FontFile & { facts: FontFacts })[] {
  const pick = pickFaces(files); return files.filter((f) => pick.some((p) => p === f || (p.facts.weight === f.facts.weight && p.facts.italic === f.facts.italic && p.facts.scripts.map((s) => s.script).join() !== f.facts.scripts.map((s) => s.script).join())));
}
const slot = (f: { weight?: number; italic?: boolean; weights?: [number, number] }): string => `${f.weights ? 'v' : f.weight ?? 400}${f.italic ? 'i' : ''}`;

const norms = new WeakMap<CustomFont, Set<string>>();
/** The names a font goes by, as the matcher compares them (worked out once per font). */
export function normsOf(f: CustomFont): Set<string> { let s = norms.get(f); if (!s) { s = new Set((f.names ?? [f.name]).map(normFamily)); norms.set(f, s); } return s; }

/** Files of one family kept. */
export async function keepFont(files: FontFile[], note: KeepNote = {}): Promise<KeepResult> {
  const read: (FontFile & { facts: FontFacts })[] = [];
  for (const f of files) { const x = f.facts ? { facts: f.facts, bytes: f.bytes } : await readFont(f.bytes); if (!isBroken(x.facts.damage)) read.push({ name: f.name, ...x }); }
  if (!read.length) return { state: 'broken' };
  const first = read[0].facts; const family = note.family || readable(first.family) || first.family || files[0].name.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
  if (isBlocked(family) || isBlocked(first.family)) return { state: 'broken' };
  await listFonts(); const key = normFamily(first.family || family); let of = fontsSync().find((f) => !f.damaged && !!f.names && normsOf(f).has(key));
  const list: { font: CustomFont; blob: Blob }[] = []; const had = of ? facesSync(of.id) : []; const shas = new Map(allFaces().filter((f) => f.sha).map((f) => [f.sha, f.of ?? f.id])); const scripts = [...new Set(read.flatMap((f) => wholeScripts(f.facts)))];
  for (const f of chosen(read)) {
    const sha = await sha256(f.bytes); if (shas.has(sha)) { of ??= fontsSync().find((x) => x.id === shas.get(sha)); continue; }
    const face = { weight: f.facts.weight, italic: f.facts.italic, ...(f.facts.weights ? { weights: f.facts.weights } : {}) }; const own = wholeScripts(f.facts);
    if (had.some((x) => slot(x) === slot(face) && own.every((s) => (x.scripts ?? []).includes(s)))) continue;
    // (Proven by the page's own reader of fonts before anything is stored.)
    try { await new FontFace('kf-look', f.bytes.slice().buffer as ArrayBuffer).load(); } catch { continue; }
    const id = uid(); const main = of ?? list[0]?.font; shas.set(sha, main?.of ?? main?.id ?? id);
    list.push({ blob: new Blob([f.bytes as Uint8Array<ArrayBuffer>], { type: 'font/ttf' }), font: { id, name: main?.name ?? family, family: main?.family ?? `KR-${id}`, script: main?.script ?? note.script ?? mainHand(scripts), size: f.bytes.length, sha, ...face, scripts: own, at: Date.now(), ...(main ? { of: main.of ?? main.id } : { names: [...new Set([first.family || family, family, ...first.names])].slice(0, 12), scripts, ...from(note, first) }) } });
  }
  if (list.length) await putFonts(list); const font = of ?? list[0]?.font; if (!font) return { state: 'broken' };
  return { state: list.length ? 'saved' : 'present', font };
}
const from = (n: KeepNote, f: FontFacts): Partial<CustomFont> => { const licence = n.licence ?? f.licence, kind = n.licenceKind && n.licenceKind !== 'unknown' ? n.licenceKind : f.licenceKind; return { ...(n.from ? { from: n.from } : {}), ...(licence ? { licence: licence.slice(0, 300) } : {}), ...(kind !== 'unknown' ? { licenceKind: kind } : {}) }; };
/** A tried font kept. */
export const keepTried = (t: Tried, note: Omit<KeepNote, 'from'> = {}): Promise<KeepResult> => keepFont(t.files, { from: t.label, ...note });

/** A font added before its file was read for what it is (or by the settings' button): read now, once, and noted. */
export async function describeFont(f: CustomFont): Promise<CustomFont> {
  if (f.scripts) return f; const blob = await db.getFile(`font:${f.id}`); if (!blob) return f;
  const { facts, bytes } = await readFont(new Uint8Array(await blob.arrayBuffer())); const broken = isBroken(facts.damage);
  const scripts = wholeScripts(facts); const hands = handsOf(scripts);
  // (Its list was guessed from its name: put right when it has no letters of that script.)
  const patch: Partial<CustomFont> = { scripts, ...(hands.length && !hands.includes(f.script) ? { script: mainHand(scripts) } : {}), weight: facts.weight, italic: facts.italic, ...(facts.weights ? { weights: facts.weights } : {}), names: [...new Set([facts.family, ...facts.names].filter(Boolean))].slice(0, 12), sha: await sha256(bytes), ...from({}, facts), ...(broken ? { damaged: true } : {}) };
  await noteFont(f.id, patch); return { ...f, ...patch };
}
