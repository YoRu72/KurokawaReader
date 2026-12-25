// A library of `n` works, as large as real ones are, put into the page's own storage by the app's own code: the facts of
// four manga (tests/data/manga/work.json), each under its own numbers and names, with three extensions' chapter lists, read
// marks and small covers. And the app's backup made and brought in, without its sheets (tests/mangastore.cjs).
import * as L from '../../src/manga/library';
import { keep, unpackKeep, type Op } from '../../src/manga/keep';
import { counted, infoKey, infoOf, knownKey, marksIn, toKnown } from '../../src/manga/known';
import { alFacts } from '../../src/manga/facts';
import { WorkPool } from '../../src/manga/works';
import { buildChapters } from '../../src/manga/chapters';
import { db, openMeta } from '../../src/db';
import * as T from '../../src/manga/tidy';
import * as C from '../../src/manga/covers';
import * as R from '../../src/manga/room';
import * as U from '../../src/manga/coverSet';
import * as P from '../../src/library/profiles';
import * as B from '../../src/backup';
import * as St from '../../src/backupStream';
import { bounded } from '../../src/storage/bounds';
import { readLists, writeLists } from '../../src/manga/listStore';
import { kept } from '../../src/manga/catalogue';
import { noteReading } from '../../src/manga/history';
import { unpack } from '../../src/storage/gz';
import type { Work } from '../../src/manga/types';
export { L, keep, db, T, C, R, U, P, B, St, bounded, readLists, writeLists, infoOf, unpack, unpackKeep, kept };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
export const SRC = ['101', '102', '103', '104', '105'].map((id, i) => ({ id, name: `Source ${i + 1}`, lang: i === 3 ? 'ar' : 'en', home: `https://s${id}.example`, repo: 'https://repo.example/index.min.json', pkg: `made.up.${id}`, version: 1, warning: 'safe', ownServer: false, supported: true, filters: 'none', prefs: false, latest: true })) as Any[];
export const chaptersOf = (i: number): number => (i % 40 === 0 ? 1000 : i % 9 === 0 ? 260 : i % 3 === 0 ? 110 : 20 + (i * 7) % 60);
const LOREM = 'A boy who wanted nothing more than to be left alone finds himself in the middle of a war that began long before he was born. ';
export const alOf = (F: Any, i: number): Any => { const base = (Object.values(F.works) as Any[])[i % 4], name = `${base.al.title.romaji} ${i}`; return { ...base.al, id: 500000 + i, idMal: 600000 + i, title: { romaji: name, english: `${base.al.title.english ?? base.al.title.romaji} ${i}`, native: `${base.al.title.native} ${i}`, userPreferred: name }, synonyms: (base.al.synonyms ?? []).map((s: string) => `${s} ${i}`), description: LOREM.repeat(7).trim(), status: i % 3 === 1 ? 'FINISHED' : 'RELEASING', coverImage: { extraLarge: `https://s4.anilist.co/file/anilistcdn/media/manga/cover/large/bx${500000 + i}.jpg`, large: `https://s4.anilist.co/file/anilistcdn/media/manga/cover/medium/bx${500000 + i}.jpg` } }; };
/** (Looked at and found to be the work, as this version keeps them: one without that mark is asked once more.) */
const listsOf = (i: number, now: number): Any[] => SRC.slice(0, 3).map((s) => ({ s, u: `/manga/${i}`, t: `T ${i}`, e: 'main', w: 1, at: now - 36e5, c: Array.from({ length: chaptersOf(i) }, (_, k) => { const n = chaptersOf(i) - k; return { url: `/manga/${i}/${n}-chapter-${n}`, name: `Vol.${1 + Math.floor(n / 10)} Ch.${n} - The name of the chapter ${n}`, number: n, scanlator: `Group ${s.id}`, at: now - k * 7 * 864e5 }; }) }));
export async function fill(F: Any, n: number, o: { from?: number; covers?: Blob[]; asked?: boolean; adult?: number[] } = {}): Promise<void> {
  const now = Date.now(), from = o.from ?? 0, cats = (L.categories().length ? L.categories() : ['Reading', 'Later', 'Done'].map((c) => L.addCategory(c)!)).map((c) => c.id), changes: Any[] = [], ops: Op[] = [], covers: [string, Blob][] = [], notes: [string, unknown][] = [];
  for (let i = from; i < from + n; i++) {
    const al = { ...alOf(F, i), ...(o.adult?.includes(i) ? { isAdult: true } : {}) }; let w = new WorkPool({ same: [], apart: [] }).add({ ...alFacts(al), full: true } as Any).get(`al:${al.id}`)!;
    w = { ...w, synopses: [...w.synopses, { lang: 'ar', text: LOREM.repeat(6).trim(), from: 'x' }] as Work['synopses'], sourceRefs: SRC.slice(0, 3).map((s) => ({ sourceId: s.id, url: `/manga/${i}`, title: al.title.romaji, edition: 'main', linkedBy: 'title' })) as Work['sourceRefs'] };
    const c = chaptersOf(i), read = Array.from({ length: Math.floor(c * 0.6) }, (_, k) => `n:${k + 1}`), lists = listsOf(i, now);
    changes.push({ key: w.key, work: w, addedAt: now - i * 36e5, category: [cats[i % 3]], read, last: { key: `n:${read.length}`, releaseId: `101|/manga/${i}/${read.length}`, page: 3, pages: 20, at: now - i * 36e5 } });
    await writeLists(w.key, { v: 1, at: now - 36e5, lists, none: { 104: now - 36e5, 105: now - 36e5 }, looked: Object.fromEntries(SRC.map((s) => [s.id, now - 36e5])), o: [{ volume: '1', chapters: ['1', '2', '3'] }], oa: now - 36e5 });
    const t = buildChapters({ lists: lists.slice(0, 1).map((l) => ({ sourceId: l.s.id, lang: l.s.lang, title: l.t, chapters: l.c })), languages: ['en'], oneshot: false } as Any), known = toKnown(t.rows, t.volumes, now); ops.push([knownKey(w.key), known], [infoKey(w.key), { ...counted(known, marksIn(read), 'en'), checkedAt: now - 36e5, note: i % 10 ? undefined : `My note on ${i}`, from: { 101: { n: c, top: c, at: now } } }]);
    ops.push([`fill:${w.key}`, { at: now, next: now + 90 * 864e5, h: now + 7 * 864e5, y: 1, p: 1, c: [{ by: 'al', url: w.cover }] }]); if (o.covers) { covers.push([`mgl:${w.key}`, o.covers[i % o.covers.length]]); notes.push([`mgl:note:${w.key}`, { u: w.cover, by: 'al', w: 460, h: 650, at: now }]); }
  }
  if (!L.libraryPort.change(changes)) throw new Error('no room'); if (o.asked) for (const c of changes) L.askedNow(c.key, now);
  for (let i = 0; i < ops.length; i += 400) await keep().write(ops.slice(i, i + 400)); for (const [k, v] of [...covers, ...notes]) await db.setMeta(k, v); await keep().write([['factsAt', now]]); await new Promise((r) => setTimeout(r, 800));
}
const sizeOf = (v: Any): number => (v instanceof Blob ? v.size : v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? (v as Any).byteLength : v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).some((x) => x instanceof Blob || ArrayBuffer.isView(x)) ? Object.values(v).reduce((a: number, x) => a + sizeOf(x), 0) : (JSON.stringify(v) ?? '').length);
/** What stands in the database and beside it, by the beginning of its keys: how many, how many bytes. */
export async function sizes(): Promise<Record<string, [number, number]>> {
  const d = await openMeta(), out: Record<string, [number, number]> = {};
  for (const store of ['meta', 'files']) await new Promise<void>((res, rej) => { const q = d.transaction(store).objectStore(store).openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return res(); const k = String(c.key), g = store === 'files' ? 'files' : k.startsWith('manga.lib:') ? 'lib' : /^mg[a-z]*:(?:work|note|page|own|index)?:?/.exec(k)?.[0] ?? k.split(':')[0], o = (out[g] ??= [0, 0]); o[0]++; o[1] += sizeOf(c.value); c.continue(); }; q.onerror = () => rej(q.error); });
  let ls = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; ls += k.length + (localStorage.getItem(k) ?? '').length; } out.localStorage = [localStorage.length, ls]; return out;
}
/** The bytes of all that is there only to be quicker, looked at one by one and not taken from any account; and of these the small covers and the large pictures. */
export async function quick(): Promise<{ all: number; small: number; large: number; n: number }> {
  const mine = new Set(L.libraryPort.all().map((e) => e.workKey)), d = await openMeta(), out = { all: 0, small: 0, large: 0, n: 0 };
  await new Promise<void>((res, rej) => { const q = d.transaction('meta').objectStore('meta').openCursor(IDBKeyRange.bound('mc', 'mh')); q.onsuccess = () => { const c = q.result; if (!c) return res(); const k = String(c.key); c.continue(); if (!/^(?:mg[acip]|mcv|mg|mgl:note):/.test(k) || k === 'mgp:index' || (/^mgc:/.test(k) && mine.has(k.slice(4))) || (/^mgl:note:/.test(k) && mine.has(k.slice(9)))) return; const b = sizeOf(c.value); out.all += b; out.n++; if (k.startsWith('mgp:s:')) out.small += b; else if (k.startsWith('mgp:')) out.large += b; }; q.onerror = () => rej(q.error); }); return out;
}
export const total = (s: Record<string, [number, number]>): number => Object.values(s).reduce((a, x) => a + x[1], 0);
/** The library as it is, to be laid beside another: cards, marks, categories, notes, counts, everything known, every list. */
export async function shot(): Promise<Record<string, unknown>> {
  const lib = L.libraryOf(), cats = new Map(lib.categories().map((c) => [c.id, c.name])), out: Record<string, unknown> = {};
  for (const e of lib.all()) { const i = await infoOf(e.workKey), l = await readLists(e.workKey), w = await db.getMeta<Work>(`mgl:work:${e.workKey}`), n = await db.getMeta<Any>(`mgl:note:${e.workKey}`); out[e.workKey] = { cat: e.category.map((c) => cats.get(c)).sort(), at: e.addedAt, read: e.readKeys.length, last: e.last, note: i.note, left: i.left, titles: w?.titles.length, syn: w?.synopses.map((s) => s.text.length), banner: w?.banner, rel: w?.relations?.map((r) => r.key), tags: w?.tags, adult: w?.adult, lists: l?.lists.map((x) => [x.s.id, x.u, x.at, x.c.length, x.c[0]]), o: l?.o, u: n?.u }; } return out;
}
export const save = (): Promise<Blob> => St.packBackup('0.0.0', B.SECTION_KEYS.filter((k) => k !== 'signins'));
/** What the sheet of the settings does with a file (views/backupSheet.ts), without its questions. */
export async function bring(f: Blob): Promise<number> { const b = await St.openBackup(f); B.applyRestore(b.data, b.kr); if (b.more) return St.bring(b.more); await unpackKeep(b.manga ?? null); return -1; }

/** Half a year of use. Every day: chapters read of works of the library, new ones found by the check, lists of covers of
 *  works that are not in it looked through, some of those opened and looked for; now and then a work put in it or taken
 *  out. The days from `from` to `to`; what stands on the device after them. */
export async function halfYear(o: { from: number; to: number; quiet: boolean; go: (ms: number) => void; look?: () => Promise<void> }): Promise<Record<string, [number, number]>> {
  let x = 7 + o.from; const chance = (n: number): number => { x = (x * 1103515245 + 12345) & 0x7fffffff; return x % n; }; const noise = (n: number): Uint8Array<ArrayBuffer> => { const u = new Uint8Array(n); for (let i = 0; i < n; i += 997) u[i] = chance(256); return u; };
  const words = (n: number): string => { let s = ''; while (s.length < n) s += `${chance(1e9).toString(36)} `; return s; }; let id = 700_000 + o.from * 100;
  const table = async (k: string): Promise<Any> => buildChapters({ lists: ((await readLists(k))?.lists ?? []).slice(0, 1).map((l) => ({ sourceId: l.s.id, lang: l.s.lang, title: l.t, chapters: l.c })), languages: ['en'], oneshot: false } as Any);
  for (let day = o.from; day <= o.to; day++) {
    const mine = L.libraryPort.all(); for (let i = 0; i < 3; i++) { // two chapters of three works read, to their end
      const e = mine[(day * 7 + i * 31) % mine.length], w = e.work, read = new Set(L.libraryPort.get(e.workKey)!.readKeys), t = await table(e.workKey), next = [...t.rows].filter((r: Any) => r.number !== null && !read.has(r.key)).sort((a: Any, b: Any) => a.number - b.number).slice(0, 2);
      for (const r of next as Any[]) { L.savePlace(w, r, { releaseId: r.releases[0].id, page: 9, pages: 20 }); L.finishChapter(w, r, t, { releaseId: r.releases[0].id, pages: 20 }); await noteReading(w, { key: r.key, number: r.number, title: r.title, lang: 'en', releaseId: r.releases[0].id, page: 19, pages: 20, seconds: 240, done: true }); }
    }
    for (let i = 0; i < Math.ceil(mine.length / 7 / 2); i++) { // a new chapter of half the works each week
      const k = mine[(day * 13 + i) % mine.length].workKey, l = await readLists(k); if (l?.lists.length) await writeLists(k, { ...l, at: Date.now(), lists: l.lists.map((x: Any) => { const n = (x.c[0]?.number ?? 0) + 1; return { ...x, at: Date.now(), c: [{ url: `${x.u}/${n}-chapter-${n}`, name: `Vol.${1 + Math.floor(n / 10)} Ch.${n} - The name of the chapter ${n}`, number: n, scanlator: `Group ${x.s.id}`, at: Date.now() }, ...x.c] }; }) } as Any);
    }
    for (let i = 0; i < 60; i++) { const k = `al:${id++}`; await db.setMeta(`mgl:note:${k}`, { u: `https://one.example/${id}.jpg`, by: 'al', w: 460, h: 650, at: Date.now() }); await C.keepLoose(k, new Blob([noise(24_000 + chance(20_000))], { type: 'image/webp' })); } // covers seen in lists
    for (let i = 0; i < 8; i++) await C.putPicture(`https://one.example/v/${day}/${i}.jpg`, new Blob([noise(150_000 + chance(500_000))], { type: 'image/jpeg' })); // the volumes' covers of one of them, in full
    for (let i = 0; i < 14; i++) await kept(`q:${day}:${i}`, 1, async () => ({ words: words(6000 + chance(30_000)) })); // searches, rows of Discover
    for (let i = 0; i < 6; i++) { // works opened that are not in the library
      const k = `al:${id++}`, now = Date.now(); await writeLists(k, { v: 1, at: now, none: {}, lists: SRC.slice(0, 2).map((s) => ({ s, u: `/m/${id}`, e: 'main', at: now, c: Array.from({ length: 60 + chance(300) }, (_, n) => ({ url: `/m/${id}/${chance(1e9)}`, name: `Ch.${n} ${words(20)}`, number: n, at: now })) })) } as Any);
      await kept(`d:${k}`, 7, async () => ({ words: words(9000) })); await db.setMeta(`mcv:${k}`, { at: now, v: words(5000) }); await db.setMeta(`mgl:note:${k}`, { u: `https://one.example/${id}.jpg`, by: 'al', at: now }); await C.keepLoose(k, new Blob([noise(38_000)], { type: 'image/webp' })); await C.putPicture(`https://one.example/${id}.jpg`, new Blob([noise(180_000 + chance(400_000))], { type: 'image/jpeg' }));
    }
    if (day % 4 === 0) { const all = L.libraryPort.all(), gone = all[all.length - 1]; const w = { ...gone.work, key: `al:${800_000 + day}`, ids: { al: 800_000 + day } }; L.libraryPort.change([{ key: w.key, work: w }, { key: gone.workKey, gone: true }]); await db.setMeta(`mgl:${w.key}`, new Blob([noise(30_000)], { type: 'image/webp' })); await writeLists(w.key, { v: 1, at: Date.now(), none: {}, lists: [] }); }
    if (day % 3 === 0) await o.look?.(); o.go(864e5); if (o.quiet) await T.tidyManga();
  }
  await new Promise((r) => setTimeout(r, 2500)); return sizes();
}
