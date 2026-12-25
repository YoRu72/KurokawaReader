// What the app's own backup carries of each work of the library, so that a new phone has it whole and asks nobody again:
// everything known of it, the chapter lists of its extensions, and the address its cover came from — never the picture, and
// no page of a chapter. One exception, small: a cover the reader chose from what cannot be fetched again (a page he cut,
// a file) goes along, made small, within a limit for each and for all of them. (Mihon's BackupCreator.kt writes the works
// with their chapters and the covers' addresses, and leaves out covers of one's own.)
// One work at a time, out and in: never the whole library in memory. A file comes from outside: what it says of a work is
// taken apart and put together again before it is kept.
import { db } from '../db';
import { registry } from '../library/profiles';
import { cleanWork } from './backupOwn';
import { openCover } from './backupPlan';
import { lookAt } from './coverLook';
import { gaveOf, type Note } from './coverOf';
import { editNote, keepOwn } from './covers';
import { keep, line, obj, strings } from './keep';
import type { WorkInfo } from './known';
import { libraryOf } from './library';
import { readLists, small, writeLists, type KeptLists, type List, type Slim } from './listStore';
import { isNever } from './policy';
import type { Rated } from './rated';
import { mineAgain } from './tidy';
import type { EngineChapter } from './engine';
import type { Work, WorkRelation } from './types';
import { named } from './whose';
import { keysOf } from './works';

/** One work's line. `b`: pictures of his own, by where they are kept; `a`: which of its entries said that it is for adults (coverOf.ts `Note.a`). */
export interface WorkLine { k: string; w?: Work; l?: KeptLists; c?: Partial<Note>; a?: Record<string, 1 | 2>; b?: { at: 'file' | 'page'; key: string; type: string; d: string }[] }
const FULL = 'mgl:work:', NOTE = 'mgl:note:', FILE = 'mcover:'; const EACH = 200_000, ALL = 8 * 1024 * 1024, WIDE = 800;
/** An address with something in it that lets one in is nobody's business. */
const SECRET = /[?&;](?:[^=&]*(?:token|secret|passw|api_?key|auth|session|sig(?:nature)?|credential)[^=&]*|key|pass|sid)=/i;
export const openAddress = (u: unknown): string | undefined => { const x = typeof u === 'string' && u.length < 3000 ? openCover(u) : undefined; return x && !SECRET.test(x) ? x : undefined; };
const b64 = async (b: Blob): Promise<string> => { const u = new Uint8Array(await b.arrayBuffer()); let s = ''; for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const blobOf = (d: string, type: string): Blob => { const s = atob(d), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return new Blob([u], { type }); };

/** Those there are in any profile's library, one after another. */
export async function* worksOut(ids: readonly string[] = registry().list.map((p) => p.id)): AsyncGenerator<WorkLine> {
  const mine = new Map<string, Work>(), pages = new Map<string, string>(); let room = ALL; let chosen: Record<string, { kept?: boolean }> = {}; try { chosen = JSON.parse(localStorage.getItem('kt.manga.covers') ?? '{}') as typeof chosen; } catch { /* none */ }
  for (const id of ids) { for (const e of libraryOf(id).all()) if (!mine.has(e.workKey)) mine.set(e.workKey, e.work); for (const [k, i] of await keep(id).many<WorkInfo>('info:')) if (i?.cover?.startsWith('page:')) pages.set(k, i.cover); }
  const picture = async (at: 'file' | 'page', key: string, b: Blob | undefined): Promise<NonNullable<WorkLine['b']>> => {
    if (!(b instanceof Blob) || room <= 0) return []; let x = b; if (x.size > EACH) x = await lookAt(x, WIDE, EACH).then((r) => r.small, () => x); if (x.size > EACH || x.size > room) return []; room -= x.size; return [{ at, key, type: x.type || 'image/jpeg', d: await b64(x) }];
  };
  for (const [k, card] of mine) {
    if (isNever(card as Work & Rated)) continue; const [w, l, n] = await Promise.all([db.getMeta<Work>(FULL + k).catch(() => undefined), readLists(k).catch(() => null), db.getMeta<Note>(NOTE + k).catch(() => undefined)]); const out: WorkLine = { k }; for (const x of new Set([k, ...keysOf(card)])) { const a = x === k ? n?.a : (await db.getMeta<Note>(NOTE + x).catch(() => undefined))?.a; if (a) (out.a ??= {})[x] = a; }
    if (w?.key) out.w = { ...w, cover: openAddress(w.cover) }; if (l) out.l = l; const u = openAddress(n?.u); if (n && (u || n.x)) out.c = { ...(u ? { u, by: n.by, ...gaveOf(n), ...(n.s ? { s: n.s } : {}), ...(n.w ? { w: n.w, h: n.h } : {}), ...(n.mx ? { mx: 1 as const } : {}) } : {}), ...(n.x ? { x: n.x } : {}), at: n.at };
    // (Chosen maybe while the card had another key, or for an entry that came to it since.)
    const keys = [k, ...keysOf(card)], file = keys.find((x) => chosen[x]?.kept), page = keys.map((x) => pages.get(x)).find(Boolean); const b = [...(file ? await picture('file', file, await db.getFile(FILE + file).catch(() => undefined)) : []), ...(page ? await picture('page', page, await db.getMeta<Blob>(`mgl:${page}`).catch(() => undefined)) : [])]; if (b.length) out.b = b;
    if (out.w || out.l || out.c || out.a || out.b) yield out;
  }
}

/* ---------- in again ---------- */
const num = (x: unknown, max = 1e15): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x >= 0 && x <= max ? x : undefined); const text = (x: unknown, max: number): string | undefined => line(x, max) || undefined;
const day = (x: unknown): string | undefined => (typeof x === 'string' && /^\d{4}(?:-\d\d){0,2}$/.test(x) ? x : undefined); const of = <T extends string>(x: unknown, all: readonly T[]): T | undefined => (all.includes(x as T) ? x as T : undefined);
const KEY = /^(?:al:\d+|anime:\d+|mb:\d+|md:[0-9a-f-]{36}|src:-?\d{1,20}\|.{1,2000}|[a-z]{2}:[\w-]{1,64})$/;
const bare = <T extends object>(o: T): T => { for (const k of Object.keys(o) as (keyof T)[]) if (o[k] === undefined || (Array.isArray(o[k]) && !(o[k] as unknown[]).length)) delete o[k]; return o; };
/** Everything of a work, not only what another app's file carries of it. */
function wholeOf(x: unknown): Work | null {
  const w = cleanWork(x); if (!w) return null; const o = obj(x); const relations = (Array.isArray(o.relations) ? o.relations : []).slice(0, 120).map(obj).flatMap((r): WorkRelation[] => { const key = typeof r.key === 'string' && KEY.test(r.key) ? r.key : undefined, title = text(r.title, 300); return key && title ? [bare<WorkRelation>({ relation: text(r.relation, 40) ?? '', key, title, format: of(r.format, ['manga', 'oneshot', 'novel'] as const), cover: openAddress(r.cover), adult: r.adult === true || undefined, rating: of(r.rating, ['safe', 'suggestive', 'erotica', 'explicit'] as const), young: of(r.young, ['never', 'cast'] as const), mixed: r.mixed === true || undefined })] : []; });
  return { ...w, ...bare({ banner: openAddress(o.banner), relations, magazines: strings(o.magazines, 20, 200).map((s) => line(s, 200)), publishers: strings(o.publishers, 20, 200).map((s) => line(s, 200)), began: day(o.began), ended: day(o.ended), books: (Array.isArray(o.books) ? o.books : []).slice(0, 600).map(obj).flatMap((b) => (typeof b.volume === 'string' && typeof b.lang === 'string' ? [bare({ volume: line(b.volume, 20), lang: line(b.lang, 20), day: day(b.day), isbn: text(b.isbn, 20), from: text(b.from, 20) ?? '' })] : [])) }) } as Work;
}
function listsOf(x: unknown, now: number): KeptLists | null {
  const o = obj(x); if (o.v !== 1 || !Array.isArray(o.lists)) return null; const at = Math.min(now, num(o.at) ?? 0), times = (v: unknown): Record<string, number> => Object.fromEntries(Object.entries(obj(v)).filter(([k, n]) => /^-?\d{1,20}$/.test(k) && typeof n === 'number' && Number.isFinite(n)).slice(0, 400).map(([k, n]) => [k, Math.min(now, n as number)]));
  const lists = o.lists.slice(0, 80).map(obj).flatMap((l): List[] => {
    const s = obj(l.s), id = String(s.id ?? ''), u = typeof l.u === 'string' ? l.u.slice(0, 2000) : ''; if (!/^-?\d{1,20}$/.test(id) || !u || !Array.isArray(l.c)) return [];
    const c = l.c.slice(0, 20_000).map(obj).flatMap((c): EngineChapter[] => (typeof c.url === 'string' && c.url.length < 3000 && typeof c.name === 'string' ? [small({ url: c.url, name: line(c.name, 400), number: num(c.number, 1e7), volume: text(c.volume, 40), scanlator: text(c.scanlator, 300), at: num(c.at), lang: text(c.lang, 20), access: of(c.access, ['locked', 'external'] as const), pages: num(c.pages, 1e5), note: text(c.note, 400) })] : []));
    const slim: Slim = { id, name: line(s.name, 120), lang: line(s.lang, 20), home: openCover(String(s.home ?? '')) ?? '', repo: typeof s.repo === 'string' ? s.repo.slice(0, 500) : '', pkg: line(s.pkg, 200), version: num(s.version) ?? 0, warning: of(s.warning, ['safe', 'mixed', 'adult'] as const) ?? 'mixed', ownServer: s.ownServer === true, supported: s.supported !== false, filters: s.filters === true, prefs: s.prefs === true, latest: s.latest === true, ...(openAddress(s.icon) ? { icon: openAddress(s.icon) } : {}) } as Slim;
    return [{ s: slim, u, ...(text(l.t, 300) ? { t: text(l.t, 300) } : {}), e: of(l.e, ['main', 'colour', 'fan-colour', 'other'] as const) ?? 'main', ...(num(l.p, 999) ? { p: num(l.p, 999) } : {}), ...(l.w === 1 || l.w === 2 ? { w: l.w } : {}), at: Math.min(now, num(l.at) ?? at), c }];
  });
  const outline = (Array.isArray(o.o) ? o.o : []).slice(0, 1000).map(obj).flatMap((v) => (typeof v.volume === 'string' && Array.isArray(v.chapters) ? [{ volume: line(v.volume, 20), chapters: strings(v.chapters, 3000, 40) }] : []));
  const not = strings(o.not, 400, 2100).filter((k) => /^-?\d{1,20}\|./.test(k));
  return { v: 1, at, ...(o.own === 1 ? { own: 1 as const } : {}), lists, ...(not.length ? { not } : {}), none: times(o.none), ...(o.looked ? { looked: times(o.looked) } : {}), ...(outline.length ? { o: outline } : {}), ...(num(o.oa) ? { oa: Math.min(now, num(o.oa)!) } : {}) };
}
const PICTURE = /^image\/(?:jpeg|png|webp|gif|avif)$/;
/** One line put where it belongs, when the work is in the library that was brought: nothing newer that is here already is
 *  replaced. False: it is damaged, or nobody's. */
export async function workIn(x: unknown, mine: ReadonlySet<string>, now = Date.now()): Promise<boolean> {
  const o = obj(x), k = typeof o.k === 'string' ? o.k : ''; if (!mine.has(k)) return false; const w = o.w ? wholeOf(o.w) : null; if (w && isNever(w as Work & Rated)) return false;
  if (w && !(await db.getMeta<Work>(FULL + k).catch(() => undefined))?.key) await db.setMeta(FULL + k, { ...w, key: k });
  const l = o.l ? listsOf(o.l, now) : null; if (l) { const here = await readLists(k); if (!here || here.at < l.at) await writeLists(k, l); }
  const c = obj(o.c), u = openAddress(c.u), by = of(c.by, ['al', 'md', 'mb', 'at', 'src'] as const), key = (v: unknown): string | undefined => (typeof v === 'string' && KEY.test(v) ? v : undefined), mark = (v: unknown): 1 | 2 | undefined => (v === 1 || v === 2 ? v : undefined), on = (Array.isArray(c.on) ? c.on : []).slice(0, 200).flatMap((v) => key(v) ?? []);
  if ((u && by) || mark(c.x)) await editNote(k, (n) => (u && by && !(n as Partial<Note>).u ? bare<Note>({ u, by, o: key(c.o), on, s: /^-?\d{1,20}$/.test(String(c.s)) ? String(c.s) : undefined, w: num(c.w, 1e5), h: num(c.h, 1e5), mx: c.mx === 1 ? 1 : undefined, x: mark(c.x), at: Math.min(now, num(c.at) ?? 0) }) : { ...n, ...(mark(c.x) ? { x: mark(c.x) } : {}) }));
  for (const [x, v] of Object.entries(obj(o.a)).slice(0, 200)) if (key(x) && mark(v)) await editNote(x, (n) => ({ ...n, a: v }));
  for (const b of (Array.isArray(o.b) ? o.b : []).slice(0, 2).map(obj)) {
    if (typeof b.d !== 'string' || b.d.length > EACH * 1.4 || !PICTURE.test(String(b.type))) continue; const p = ((): Blob | null => { try { return blobOf(b.d as string, b.type as string); } catch { return null; } })(); if (!p) continue;
    const at = String(b.key); if (b.at === 'file' && key(at)) { if (!(await db.getFile(FILE + at).catch(() => undefined))) await db.putFile(FILE + at, p); } else if (b.at === 'page' && at.startsWith('page:') && key(named(at)) && !(await db.getMeta<Blob>(`mgl:${at}`).catch(() => undefined))) { await db.setMeta(`mgl:${at}`, p); await keepOwn(k, at, p); }
  }
  return true;
}
/** The works in the libraries as they stand now (the brought ones are written first). */
export const keysNow = (): ReadonlySet<string> => { mineAgain(); return new Set(registry().list.flatMap((p) => libraryOf(p.id).all().map((e) => e.workKey))); };
