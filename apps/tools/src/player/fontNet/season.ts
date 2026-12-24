// A whole season's fonts at once, before anybody presses play: every subtitle, every attached font and every font file
// of a folder or a download read once — what each holds is kept, so the next look reads only what is new —, one list
// («12 of 14 ready»), and only the missing ones asked of the sources. And the next episode's, while one plays. What
// counts as ready is what the player itself would find (fontSources.ts, choices.ts).
import type { Task } from '../../engine/types';
import type { FontFile, FontReport } from '../fontResolve';
import { normName } from '../fontResolve';
import { decode, wholeFiles } from './prefetch';
import { lettersOf, normFamily } from '../../../../../shared/font-ts/normalise';
import type { FamilyState, FontState } from './index';

export interface SeasonFile { path: string; size: number; mtime?: number }
/** Where to read: a folder (three levels in), a download, the files themselves, or a video (the episodes of its show
 *  beside it). */
export type SeasonFrom = { dir: string } | { task: Task } | { files: SeasonFile[] } | { beside: string };
/** `here`: on the device or with every file that asks for it; `chosen`: another font of the user's choice; `left`: left
 *  as it is by his word; `like`: drawn in a look-alike for now; `missing`: not asked yet; the rest: what became of the
 *  asking. */
export type SeasonState = 'here' | 'chosen' | 'left' | 'like' | 'missing' | 'searching' | 'needsUser' | 'notFound' | 'offline' | 'failed';
export interface SeasonFont { family: string; state: SeasonState; /** The files that ask for it. */ files: string[]; /** …those that do not find it. */ without: string[]; /** Its letters in them, each once. */ letters: string; chosen?: string; like?: string; /** needsUser: the host whose check the user may pass. */ host?: string }
export interface Season { /** Files to read, and read so far. */ files: number; read: number; /** Those that could not be read. */ unread: string[]; /** Videos whose subtitles inside cannot be looked at here. */ closed: number; fonts: SeasonFont[]; ready: number; total: number; stage: 'reading' | 'asking' | 'done' }

type Asks = { family: string; /** null: named, its lines not read (only a subtitle's head was). */ letters: string | null };
interface Said { names: string[]; asks: Asks[]; closed?: true }
export interface SeasonDeps {
  list(dir: string): Promise<{ name: string; path: string; dir: boolean; size: number; mtime?: number }[]>;
  read(path: string): Promise<Uint8Array | null>;
  inside(path: string): Promise<{ names: string[]; heads: string[] } | null>;
  fontsUsed(text: string): string[]; familyNames(b: Uint8Array): string[]; sectionNames(text: string): Promise<string[]>;
  /** The device's own fonts, and what the player makes of these names with them (the user's choices in it). */
  device(): Promise<FontFile[]>; report(names: string[], files: FontFile[]): Promise<FontReport>;
  reaches(font: string, file: string): boolean;
  ensure(families: string[], o: { low?: boolean; force?: boolean; text: string }): Promise<Record<string, FontState>>;
  states(on: (s: FamilyState) => void): () => void; stateOf(family: string): FamilyState | undefined; left(family: string): boolean;
  parse(name: string): { title?: string; episode?: number };
  enabled(): Promise<boolean>; metered(): boolean;
  kept: { get(): Promise<Record<string, Said & { at: number }>>; put(v: Record<string, Said & { at: number }>): Promise<void> };
}
const KEPT = 'fontSeason'; const KEPT_MAX = 600;
let real: Promise<SeasonDeps> | null = null;
const defaults = (): Promise<SeasonDeps> => (real ??= (async (): Promise<SeasonDeps> => {
  const [F, R, S, I, Fi, C, db, P, A] = await Promise.all([import('../fonts'), import('../fontResolve'), import('../fontSources'), import('./index'), import('../files'), import('./choices'), import('../../db').then((m) => m.db), import('../../anime/anitomy'), import('../../anime/library')]);
  return {
    list: A.list, read: Fi.readLocal, inside: async (p) => { const E = await import('../embedded'); return E.canReadEmbedded() ? E.fontsInside(p) : null; },
    fontsUsed: F.fontsUsed, familyNames: F.familyNames, sectionNames: async (t) => (/^\s*\[fonts\]/im.test(t) ? (await import('../assFonts')).assSectionFonts(t).flatMap((f) => F.familyNames(f.bytes)) : []),
    device: () => S.gatherFonts({}), report: (n, f) => S.withChoices(R.resolveFonts(n, f), f), reaches: S.reachesFont,
    ensure: (f, o) => I.ensureFonts(f, o), states: I.subscribe, stateOf: I.stateOf, left: (n) => C.choiceFor(n)?.use === 'leave', parse: P.parseFilename,
    enabled: async () => (await I.onlinePrefs()).enabled, metered: () => { const c = (navigator as unknown as { connection?: { saveData?: boolean; metered?: boolean; type?: string } }).connection; return !!(c && (c.saveData || c.metered || c.type === 'cellular')); },
    kept: { get: async () => (await db.getMeta<Record<string, Said & { at: number }>>(KEPT)) ?? {}, put: (v) => db.setMeta(KEPT, v) },
  };
})());

const NEEDED: (keyof SeasonDeps)[] = ['list', 'read', 'inside', 'fontsUsed', 'familyNames', 'sectionNames', 'device', 'report', 'reaches', 'ensure', 'states', 'stateOf', 'left', 'parse', 'enabled', 'metered', 'kept'];
const depsOf = async (d: Partial<SeasonDeps>): Promise<SeasonDeps> => (NEEDED.every((k) => k in d) ? (d as SeasonDeps) : { ...(await defaults()), ...d });

const SUB = /\.(ass|ssa)$/i; const FONT = /\.(ttf|otf|ttc|otc)$/i; const VIDEO = /\.(mkv|mka|mks)$/i; const ANY = /\.(ass|ssa|ttf|otf|ttc|otc|mkv|mka|mks)$/i;
const MAX_FILES = 600; const MAX_SUB = 8 << 20; const MAX_FONT = 40 << 20; const MAX_LOOSE = 200;
const baseOf = (p: string): string => p.replace(/^.*[\\/]/, ''); const stemOf = (p: string): string => baseOf(p).replace(/\.[^.]+$/, '').toLowerCase(); const dirOf = (p: string): string => p.replace(/[\\/][^\\/]*$/, '');
const titleKey = (s?: string): string => (s ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
const breath = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });

/** A download's files that are all here (one still coming is not read: half a subtitle would be remembered as the whole). */
const hereOf = (x: Task): SeasonFile[] => wholeFiles(x.state === 'done' ? x : { ...x, files: x.files.map((f) => (f.size > 0 && f.done >= f.size ? f : { ...f, priority: 0 })) });
/** The files to read, from wherever it is asked. */
async function filesOf(from: SeasonFrom, D: SeasonDeps, stop: () => boolean): Promise<SeasonFile[]> {
  if ('files' in from) return from.files.filter((f) => ANY.test(f.path)); if ('task' in from) return hereOf(from.task).filter((f) => ANY.test(f.path));
  const out: SeasonFile[] = []; const walk = async (dir: string, depth: number): Promise<void> => {
    if (stop() || out.length >= MAX_FILES) return; const es = await D.list(dir).catch(() => []); for (const e of es) if (!e.dir && ANY.test(e.name) && !e.name.startsWith('.') && out.length < MAX_FILES) out.push({ path: e.path, size: e.size, mtime: e.mtime });
    if (depth < 3) for (const e of es) if (e.dir && !e.name.startsWith('.')) await walk(e.path, depth + 1);
  };
  if ('dir' in from) { await walk(from.dir.replace(/[\\/]+$/, '') || from.dir, 0); return out; }
  // (A folder of downloads holds many shows: only this one's files, and the fonts the player would look at for them.)
  await walk(dirOf(from.beside), 2); const want = titleKey(D.parse(baseOf(from.beside)).title); const mine = out.filter((f) => !FONT.test(f.path) && (f.path === from.beside || (want !== '' && titleKey(D.parse(baseOf(f.path)).title) === want)));
  return [...mine, ...out.filter((f) => FONT.test(f.path) && mine.some((m) => D.reaches(f.path, m.path)))];
}
const asksOf = (text: string, D: SeasonDeps, head: boolean): Asks[] => {
  const seen = new Set<string>(); const out: Asks[] = [];
  for (const family of D.fontsUsed(text)) { const k = normName(family); if (!k || seen.has(k)) continue; seen.add(k); const letters = lettersOf(text, family); if (head) out.push({ family, letters: letters || null }); else if (letters !== '') out.push({ family, letters }); }
  return out;
};
async function readOne(f: SeasonFile, D: SeasonDeps): Promise<Said | null> {
  if (VIDEO.test(f.path)) { const x = await D.inside(f.path).catch(() => null); return x ? { names: x.names, asks: x.heads.flatMap((h) => asksOf(h, D, true)) } : { names: [], asks: [], closed: true }; }
  if (f.size > (SUB.test(f.path) ? MAX_SUB : MAX_FONT)) return null; const b = await D.read(f.path).catch(() => null); if (!b) return null;
  if (FONT.test(f.path)) return { names: D.familyNames(b), asks: [] }; const text = decode(b); return { names: await D.sectionNames(text).catch(() => []), asks: asksOf(text, D, false) };
}
/** The video a subtitle file belongs to: named after it, else the same episode's. */
function videosOf(sub: string, videos: string[], D: SeasonDeps): string[] {
  const s = stemOf(sub); const by = videos.filter((v) => s.startsWith(stemOf(v))); if (by.length) return by; const p = D.parse(baseOf(sub)); return p.episode === undefined ? [] : videos.filter((v) => { const q = D.parse(baseOf(v)); return q.episode === p.episode && titleKey(q.title) === titleKey(p.title); });
}
/** A short subtitle naming each family with its own letters: how the engine learns the scripts each one needs (one whose
 *  letters are not known is left out: then those of the whole season stand for it). */
export const sampleText = (all: { family: string; letters: string }[]): string => { const l = all.filter((x) => x.letters); return `[V4+ Styles]\nFormat: Name, Fontname\n${l.map((x, i) => `Style: k${i},${x.family.replace(/,/g, ' ')}`).join('\n')}\n\n[Events]\nFormat: Layer, Style, Text\n${l.map((x, i) => `Dialogue: 0,k${i},${x.letters.replace(/[{}\\\r\n]/g, '')}`).join('\n')}\n`; };

export interface SeasonOpts { signal?: AbortSignal; gone?: () => boolean; on?: (s: Season) => void; /** The missing ones asked of the sources too (else only the list). */ ask?: boolean; /** …in the background, after whatever a playing video waits for. */ low?: boolean; /** …those asked in vain lately as well (the user's «try again»). */ force?: boolean }
/** The fonts of a season: read, listed, and — with `ask` — the missing ones fetched, told as they come. */
export async function seasonFonts(from: SeasonFrom, o: SeasonOpts = {}, d: Partial<SeasonDeps> = {}): Promise<Season> {
  const D = await depsOf(d); const stop = (): boolean => o.signal?.aborted === true || o.gone?.() === true;
  const all = await filesOf(from, D, stop); const loose = all.filter((f) => FONT.test(f.path)); const files = [...all.filter((f) => SUB.test(f.path)), ...loose.slice(0, MAX_LOOSE), ...all.filter((f) => VIDEO.test(f.path))];
  const out: Season = { files: files.length, read: 0, unread: [], closed: 0, fonts: [], ready: 0, total: 0, stage: 'reading' }; const tell = (): void => { try { o.on?.({ ...out, fonts: out.fonts.map((x) => ({ ...x })) }); } catch { /* the page's */ } };
  const kept = await D.kept.get().catch(() => ({} as Record<string, Said & { at: number }>)); let fresh = 0; const said = new Map<string, Said>(); const now = Date.now(); tell();
  for (const f of files) {
    if (stop()) break; const key = `${f.path}|${f.size}|${f.mtime ?? 0}`; let s: Said | null = kept[key] ?? null;
    if (!s) { s = await readOne(f, D); if (s && !s.closed) { kept[key] = { ...s, at: now }; fresh++; } await breath(); } else kept[key].at = now;
    out.read++; if (!s) out.unread.push(f.path); else { said.set(f.path, s); if (s.closed) out.closed++; } if (out.read % 4 === 0) tell();
  }
  if (fresh) { const l = Object.entries(kept).sort((a, b) => b[1].at - a[1].at).slice(0, KEPT_MAX); await D.kept.put(Object.fromEntries(l)).catch(() => undefined); }
  // Each family once, with the files that ask for it and those that carry it.
  const videos = files.filter((f) => VIDEO.test(f.path)).map((f) => f.path); const fams = new Map<string, SeasonFont & { set: Set<string>; bare: Set<string> }>(); const has = (names: string[], k: string): boolean => names.some((n) => normName(n) === k);
  for (const f of files) {
    const s = said.get(f.path); if (!s?.asks.length) continue; const own = [s, ...(SUB.test(f.path) ? videosOf(f.path, videos, D).map((v) => said.get(v)!) : [])].filter(Boolean).flatMap((x) => x.names); const near = loose.filter((x) => D.reaches(x.path, f.path)).flatMap((x) => said.get(x.path)?.names ?? []);
    for (const a of s.asks) {
      const k = normName(a.family); let x = fams.get(k); if (!x) { x = { family: a.family, state: 'missing', files: [], without: [], letters: '', set: new Set(), bare: new Set() }; fams.set(k, x); }
      if (!x.files.includes(f.path)) x.files.push(f.path); for (const c of a.letters ?? '') if (x.set.size < 400) x.set.add(c); if (!has(own, k) && !has(near, k)) x.bare.add(f.path);
    }
  }
  for (const x of fams.values()) x.letters = [...x.set].join('');
  const settle = async (): Promise<void> => {
    const report = await D.report([...fams.values()].map((x) => x.family), await D.device().catch(() => []));
    out.fonts = [...fams.values()].map((x): SeasonFont => {
      const p = report.found[normName(x.family)]; const st = D.stateOf(x.family); const base = { family: x.family, files: x.files, without: p && !p.like ? [] : [...x.bare], letters: x.letters };
      if (p?.chosen) return { ...base, state: 'chosen', chosen: p.chosen }; if (p && !p.like) return { ...base, state: 'here' }; if (!x.bare.size) return { ...base, state: 'here' }; if (D.left(x.family)) return { ...base, state: 'left' };
      if (p?.like) return { ...base, state: 'like', like: p.like }; return { ...base, ...stateNow(st) };
    }).sort((a, b) => Number(READY.has(b.state)) - Number(READY.has(a.state)) || b.files.length - a.files.length || a.family.localeCompare(b.family)); count();
  };
  const count = (): void => { out.total = out.fonts.length; out.ready = out.fonts.filter((x) => READY.has(x.state)).length; };
  await settle(); const want = out.fonts.filter((x) => !READY.has(x.state));
  if (!o.ask || !want.length || stop() || !(await D.enabled().catch(() => false))) { out.stage = 'done'; tell(); return out; }
  out.stage = 'asking'; tell(); const byKey = new Map(out.fonts.map((x) => [normName(x.family), x]));
  const off = D.states((s) => { const x = byKey.get(normName(s.family)); if (!x || READY.has(x.state) || stop()) return; const n = stateNow(s); if (n.state === 'missing' || (x.state === 'like' && n.state !== 'here')) return; Object.assign(x, n); count(); tell(); });
  const halt = new Promise<void>((r) => { o.signal?.addEventListener('abort', () => r(), { once: true }); });
  try { await Promise.race([D.ensure(want.map((x) => x.family), { text: sampleText(want), ...(o.low ? { low: true } : {}), ...(o.force ? { force: true } : {}) }), halt]); } catch { /* said by each one's state */ } finally { off(); }
  // (What the player would find now: a font fetched, a look-alike taken.)
  await settle(); out.stage = 'done'; tell(); return out;
}
const READY = new Set<SeasonState>(['here', 'chosen', 'left']);
export const isReady = (s: SeasonState): boolean => READY.has(s);
function stateNow(s: FamilyState | undefined): { state: SeasonState; host?: string } {
  switch (s?.state) {
    case undefined: return { state: 'missing' }; case 'saved': case 'present': return { state: s!.by === 'like' ? 'like' : 'here' };
    // (Found nowhere, its lines in the usual font: still missing, whatever they are drawn in.)
    case 'replaced': return { state: s!.by === 'like' ? 'like' : s!.by === 'choice' ? 'here' : 'notFound' };
    case 'searching': return { state: 'searching' }; case 'needsUser': return { state: 'needsUser', ...(s!.host ? { host: s!.host } : {}) }; case 'offline': return { state: 'offline' }; case 'failed': return { state: 'failed' }; default: return { state: 'notFound' };
  }
}

/* ---------- the next episode's, while one plays ---------- */
const ahead = new Set<string>();
/** (Tests) */
export const _forgetAhead = (): void => { ahead.clear(); };
export interface Playing { /** The file playing, when it is one on the device; its name otherwise. */ path?: string; name?: string; /** What plays after it, when the queue knows (a file on the device). */ next?: string; /** The download it plays from (its next episode may have come already). */ task?: Task }
/** The files of the episode after the one playing: the video and the subtitles named after it, with the fonts beside. */
async function nextFiles(p: Playing, D: SeasonDeps): Promise<SeasonFile[]> {
  const at = p.path ?? p.next; const pool: SeasonFile[] = p.task ? hereOf(p.task) : []; if (at) for (const f of await D.list(dirOf(at)).catch(() => [])) { if (!f.dir) { if (!pool.some((x) => x.path === f.path)) pool.push({ path: f.path, size: f.size, mtime: f.mtime }); } else if (/^(fonts?|attachments?|subs?|subtitles?)$/i.test(f.name)) for (const g of await D.list(f.path).catch(() => [])) if (!g.dir) pool.push({ path: g.path, size: g.size, mtime: g.mtime }); }
  let test: (f: SeasonFile) => boolean;
  if (p.next) { const s = stemOf(p.next); const n = D.parse(baseOf(p.next)); test = (f) => f.path === p.next || stemOf(f.path).startsWith(s) || (SUB.test(f.path) && n.episode !== undefined && same(D.parse(baseOf(f.path)), n.title, n.episode)); }
  else { const me = D.parse(baseOf(p.path ?? p.name ?? '')); if (me.episode === undefined || !titleKey(me.title)) return []; test = (f) => same(D.parse(baseOf(f.path)), me.title, me.episode! + 1); }
  const mine = pool.filter((f) => (SUB.test(f.path) || VIDEO.test(f.path)) && test(f)); return mine.length ? [...mine, ...pool.filter((f) => FONT.test(f.path) && mine.some((m) => D.reaches(f.path, m.path))).slice(0, 60)] : [];
}
const same = (a: { title?: string; episode?: number }, title: string | undefined, ep: number): boolean => a.episode === ep && titleKey(a.title) === titleKey(title);
/** The next episode's fonts fetched in the background while this one plays; null when there is nothing to do (no next
 *  one here, done before, the feature off, mobile data). */
export async function fontsAhead(p: Playing, o: { signal?: AbortSignal; /** The player closed: nothing more read. */ gone?: () => boolean } = {}, d: Partial<SeasonDeps> = {}): Promise<Season | null> {
  const D = await depsOf(d); if (D.metered() || !(await D.enabled().catch(() => false))) return null;
  const files = await nextFiles(p, D); const key = files.map((f) => f.path).sort().join('|'); if (!files.length || ahead.has(key) || o.signal?.aborted || o.gone?.()) return null; ahead.add(key); if (ahead.size > 60) ahead.delete([...ahead][0]);
  return seasonFonts({ files }, { ask: true, low: true, signal: o.signal, gone: o.gone }, D);
}
