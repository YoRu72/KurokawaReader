// The Manga library as a backup that Mihon restores (.tachibk): one file for all of it. Each work goes in as a favourite
// from the source most of it was read from, its other places beside it as works only read there; every chapter known of it
// goes along under the address that source gave it, and one whose address is not known under its number: when Mihon next
// asks the source, it hands what it knew of a chapter that is gone to the new one of the same number.
// What Mihon has no room for (a work without a source, volumes finished, days read, own choices) is told to the page and
// put, for reading back here, in a field of our own that Mihon passes by (backupOwn.ts).
// Field numbers from Mihon's data/backup/models (commit e432937015fd6a8ba91f9cfec4e1692e6a265c3c), Copyright © 2015
// Javier Tomás, © 2024 Mihon Open Source Project, Apache License 2.0 (NOTICE.md); the writer itself is our own.
import { activeId } from '../library/profiles';
import { chapterAt } from './chapterAddress';
import type { EngineSource } from './engine';
import { fullOf } from './backupBring';
import { mayList, openCover, SORT } from './backupPlan';
import type { Own } from './backupOwn';
import type { HistWork } from './history';
import { keep, type Keep } from './keep';
import { marksIn, type KnownChapter, type Tracked, type WorkInfo } from './known';
import type { AnyLibrary } from './library';
import { OURS, type RawStore } from './mihonBackup';
import { isNever as never } from './policy';
import { ReadMarks, type MarksData } from './readMarks';
import { addressesOf, isSeen, type Addresses, type Seen, type SeenAt } from './seen';
import { shelfPrefs } from './shelf';
import { shownTitle } from './titles';
import type { ChapterKey, ChapterRow, LibraryEntry, Work } from './types';

/* ---------- protobuf, as much of it as is needed ---------- */
const utf8 = new TextEncoder(); const f32 = new DataView(new ArrayBuffer(4));
class Out {
  private b = new Uint8Array(4096); private n = 0;
  private room(k: number): void { if (this.n + k > this.b.length) { const b = new Uint8Array(Math.max(this.b.length * 2, this.n + k)); b.set(this.b.subarray(0, this.n)); this.b = b; } }
  private varint(v: number): void { this.room(10); while (v > 127) { this.b[this.n++] = (v % 128) | 128; v = Math.floor(v / 128); } this.b[this.n++] = v; }
  /** A whole number not below nought. */
  int(f: number, v: number): this { this.varint(f * 8); this.varint(Math.max(0, Math.round(v) || 0)); return this; }
  yes(f: number, v: boolean): this { return this.int(f, v ? 1 : 0); }
  /** A 64-bit number that may be below nought. */
  id(f: number, v: string): this { this.varint(f * 8); this.room(10); let x = BigInt.asUintN(64, BigInt(v)); while (x > 127n) { this.b[this.n++] = Number(x & 127n) | 128; x >>= 7n; } this.b[this.n++] = Number(x); return this; }
  float(f: number, v: number): this { this.varint(f * 8 + 5); this.room(4); f32.setFloat32(0, v, true); for (let i = 0; i < 4; i++) this.b[this.n++] = f32.getUint8(i); return this; }
  bytes(f: number, v: Uint8Array): this { this.varint(f * 8 + 2); this.varint(v.length); this.room(v.length); this.b.set(v, this.n); this.n += v.length; return this; }
  str(f: number, v: string): this { return this.bytes(f, utf8.encode(v)); }
  /** Nothing for an empty one. */
  text(f: number, v: string | undefined | null): this { return v ? this.str(f, v) : this; }
  msg(f: number, write: (o: this) => void): this {
    this.varint(f * 8 + 2); const at = this.n; this.room(1); this.n++; write(this); const size = this.n - at - 1; let k = 1; for (let x = size; x > 127; x = Math.floor(x / 128)) k++;
    if (k > 1) { this.room(k); this.b.copyWithin(at + k, at + 1, this.n); } const end = at + k + size; this.n = at; this.varint(size); this.n = end; return this;
  }
  take(): Uint8Array { const out = this.b.slice(0, this.n); this.n = 0; return out; }
}

/* ---------- one work ---------- */
const STATUS: Partial<Record<NonNullable<Work['status']>, number>> = { ongoing: 1, finished: 2, cancelled: 5, hiatus: 6, upcoming: 8 }; const STATE: Record<string, number> = { CURRENT: 1, COMPLETED: 2, PAUSED: 3, DROPPED: 4, PLANNING: 5, REPEATING: 6 };
const PAGE: Record<number, string> = { 1: 'https://myanimelist.net/manga/', 2: 'https://anilist.co/manga/' }; const ASCENDING = 0b1000000;
interface Rec { key: string; work: Work; kept: boolean; at: number; marks: ReadMarks; data: MarksData; cats: string[]; last?: LibraryEntry['last']; entry?: LibraryEntry; info: WorkInfo; known: readonly KnownChapter[]; hist?: HistWork; addr: Addresses }
interface Line { key: ChapterKey; url: string; n?: number; v?: string; name: string; read: boolean; marked: boolean; page: number; found: number; at: number; lang?: string }
/** What the key itself says: «v3/n:12.5», «n:12#1», «vol:3». */
function said(k: ChapterKey): { n?: number; v?: string } { const m = /^(?:v([^/]+)\/)?n:(\d+(?:\.\d+)?)(?:#(\d))?$/.exec(k); if (m) return { n: Number(m[3] && m[3] !== '0' ? `${m[2]}.${m[3]}` : m[2]), ...(m[1] ? { v: m[1] } : {}) }; const v = /^vol:(.+)$/.exec(k); return v ? { v: v[1] } : {}; }
const nameOf = (v: string | undefined, n: number | undefined, t: string | undefined, key: string): string => { const at = [v ? `Vol.${v}` : '', n !== undefined ? `Ch.${n}` : ''].filter(Boolean).join(' '); return at && t ? `${at} - ${t}` : at || t || key.replace(/^x:/, ''); };
/** Places Mihon can hold: a source of its own, by its number. */
const placesOf = (w: Work): { at: string; source: string; url: string; title?: string; own: boolean }[] => { const out = new Map<string, ReturnType<typeof placesOf>[number]>(); for (const r of w.sourceRefs) if (/^-?\d{1,19}$/.test(r.sourceId) && r.url) out.set(`${r.sourceId}|${r.url}`, { at: `${r.sourceId}|${r.url}`, source: r.sourceId, url: r.url, title: r.title, own: r.linkedBy !== 'title' }); return [...out.values()]; };
/** The entries of a work: the first is the favourite. */
function entriesOf(r: Rec): { place: ReturnType<typeof placesOf>[number]; lines: Line[]; past: { url: string; at: number; s: number }[] }[] {
  const places = placesOf(r.work); if (!places.length) return []; const known = new Map(r.known.map((k) => [k.k, k])), hist = new Map((r.hist?.c ?? []).map((c) => [c.k, c])), marks = new Set(r.info.marks);
  const urls = new Map<string, Map<string, ChapterKey>>(places.map((p) => [p.at, new Map(r.addr[p.at] ? addressesOf(r.addr[p.at]).map((x): [string, ChapterKey] => [x.url, x.key]) : [])]));
  // (An address noted while reading says its source, and the work's place there only when there is one.)
  const placeOf = (id: string): { at: string; url: string } | null => { const i = id.indexOf('|'); if (i < 0) return null; const s = id.slice(0, i), { url, of } = chapterAt(id.slice(i + 1)), l = places.filter((p) => p.source === s); const p = (of !== undefined && l.find((x) => x.url === of)) || (l.find((x) => urls.get(x.at)!.has(url)) ?? l[0]); return p && url ? { at: p.at, url } : null; };
  for (const [k, id] of [...(r.hist?.c ?? []).map((c): [string, string] => [c.k, c.r]), ...(r.last ? [[r.last.key, r.last.releaseId] as [string, string]] : [])]) { const p = placeOf(id); if (p && !urls.get(p.at)!.has(p.url)) urls.get(p.at)!.set(p.url, k); }
  const row = (k: ChapterKey): boolean => { const o = known.get(k), s = said(k); return r.marks.isRead({ key: k, number: o?.n ?? s.n ?? null, volume: o?.v ?? s.v, parts: o?.p?.map((x) => ({ key: x })) } as unknown as ChapterRow); }; const reads = new Map([...urls].map(([at, u]) => [at, [...u.values()].filter(row).length]));
  places.sort((a, b) => Number(b.own) - Number(a.own) || reads.get(b.at)! - reads.get(a.at)! || urls.get(b.at)!.size - urls.get(a.at)!.size || (r.info.from?.[b.source]?.n ?? 0) - (r.info.from?.[a.source]?.n ?? 0));
  const line = (k: ChapterKey, url: string): Line => { const o = known.get(k), h = hist.get(k), s = said(k), n = o?.n ?? h?.n ?? s.n, v = o?.v ?? s.v, read = row(k), lang = o?.l.length === 1 ? o.l[0] : h?.l; const page = read ? 0 : h && !h.d ? h.p : r.last?.key === k ? r.last.page : 0; return { key: k, url, ...(n !== undefined ? { n } : {}), ...(v ? { v } : {}), name: nameOf(v, n, h?.t, k), read, marked: marks.has(k), page, found: o?.f ?? 0, at: o?.at ?? 0, ...(lang && lang !== 'und' ? { lang } : {}) }; };
  const first = urls.get(places[0].at)!, has = new Set(first.values()); const all = [...known.keys(), ...r.marks.keys(), ...marks, ...hist.keys(), ...(r.last ? [r.last.key] : [])];
  // (Of a chapter kept both whole and in parts one is enough.)
  for (const k of new Set(all)) if (!has.has(k) && !(k.includes('#') && has.has(k.slice(0, k.indexOf('#')))) && !known.get(k)?.p?.every((x) => has.has(x))) first.set(`#${k}`, k);
  const past = new Map<string, { url: string; at: number; s: number }[]>(); for (const c of r.hist?.c ?? []) { const p = placeOf(c.r) ?? { at: places[0].at, url: [...first].find(([, k]) => k === c.k)?.[0] ?? '' }; if (!p.url || c.at <= 0) continue; const l = past.get(p.at), x = { url: p.url, at: c.at, s: c.s }; if (l) l.push(x); else past.set(p.at, [x]); }
  return places.map((place, i) => ({ place, past: past.get(place.at) ?? [], lines: [...urls.get(place.at)!].map(([url, k]) => line(k, url)).sort((a, b) => (b.n ?? -1) - (a.n ?? -1)) })).filter((x, i) => i === 0 || x.lines.length);
}
function tracksOf(r: Rec): Tracked[] { const l = [...(r.info.tracks ?? [])], al = r.entry?.al, id = al?.id; if (al && id && !l.some((t) => t.s === 2)) l.push({ s: 2, id: String(id), ...(al.progress ? { p: al.progress } : {}), ...((n) => (n ? { t: n } : {}))(al.of?.chapters ?? (id === r.work.ids.al ? r.work.chapters : undefined)), ...(al.status && STATE[al.status] ? { st: STATE[al.status] } : {}) }); return l; }
/** This work as it is here. */
function ownOf(r: Rec): Own {
  const al = r.entry?.al; const { relations: _r, banner: _b, ...w } = r.work; return { v: 1, k: r.key, w, ...(r.kept ? { kept: 1 as const } : {}), ...(r.cats.length ? { cat: r.cats } : {}), at: r.at, m: r.data, ...(r.last ? { last: r.last } : {}), ...(r.entry?.lang ? { lang: r.entry.lang } : {}), ...(r.entry?.synopsisLang ? { syn: r.entry.synopsisLang } : {}), ...(r.entry?.preferredGroups.length ? { groups: r.entry.preferredGroups } : {}), ...(r.entry?.readerPrefs ? { prefs: r.entry.readerPrefs } : {}), ...(al ? { al: { ...(al.id ? { id: al.id } : {}), status: al.status, progress: al.progress, progressVolumes: al.progressVolumes } } : {}), info: r.info, ...(r.known.length ? { known: [...r.known] } : {}), ...(r.hist ? { hist: { c: r.hist.c, d: r.hist.d } as HistWork } : {}), ...(Object.keys(r.addr).length ? { addr: r.addr } : {}) };
}
function write(o: Out, r: Rec, cats: ReadonlyMap<string, number>): boolean {
  const l = entriesOf(r); if (!l.length) return false; const w = r.work, title = shownTitle(w), tracks = tracksOf(r), mode = r.entry?.readerPrefs?.mode ?? 0; const about = w.synopses.find((s) => s.lang === 'en') ?? w.synopses[0]; const cover = openCover(r.info.cover ?? '') ?? openCover(w.cover ?? '');
  l.forEach(({ place, lines, past }, i) => o.msg(1, (m) => {
    const name = place.title || title; m.id(1, place.source).str(2, place.url).str(3, name).text(5, w.authors.join(', ')).text(6, about?.text); for (const g of w.genres ?? []) m.text(7, g); m.int(8, w.status ? STATUS[w.status] ?? 0 : 0).text(9, cover).int(13, r.at).int(14, mode);
    lines.forEach((c, n) => m.msg(16, (x) => { x.str(1, c.url).str(2, c.name).yes(4, c.read).yes(5, c.marked).int(6, c.page).int(7, c.found).int(8, c.at).float(9, c.n ?? -1).int(10, n).text(14, c.v).text(17, c.lang); }));
    if (i === 0) { for (const c of r.cats) { const at = cats.get(c); if (at !== undefined) m.int(17, at); } if (r.kept) for (const t of tracks) if (/^\d{1,18}$/.test(t.id)) m.msg(18, (x) => { x.int(1, t.s).int(2, 0).text(4, PAGE[t.s] && PAGE[t.s] + t.id).str(5, title).float(6, t.p ?? 0).int(7, t.t ?? 0).float(8, t.v ?? 0).int(9, t.st ?? 0).id(100, t.id); }); }
    m.yes(100, r.kept && i === 0).int(103, mode); for (const h of past) m.msg(104, (x) => { x.str(1, h.url).int(2, h.at).int(3, h.s * 1000); }); for (const g of r.info.groupsOut ?? []) m.text(108, g); if (i === 0) m.text(110, r.info.note); for (const t of new Set(w.titles.map((x) => x.text))) if (t !== name) m.text(114, t); if (w.adult) m.int(117, 3); m.text(121, w.origin);
    const mu = /^[a-z0-9]{1,16}$/.test(w.ids.mu ?? '') ? [...w.ids.mu!].reduce((n, c) => n * 36n + BigInt(parseInt(c, 36)), 0n).toString() : ''; for (const [k, v] of [['anilist', w.ids.al], ['myanimelist', w.ids.mal], ['kitsu', w.ids.kt], ['mangaupdates', mu], ['mangabaka', w.ids.mb]] as const) if (v) m.msg(123, (x) => { x.str(1, k).str(2, String(v)); });
    m.str(OURS, JSON.stringify(i === 0 ? ownOf(r) : { v: 1, k: r.key, also: 1 }));
  })); return true;
}

/* ---------- the file ---------- */
export interface ExportDeps { library: AnyLibrary; keep: Keep; now?: number; full?: (key: string) => Promise<Work | null>; /** To give the sources their names. */ sources?: readonly Pick<EngineSource, 'id' | 'name' | 'lang'>[]; /** Repositories added here. */ stores?: readonly RawStore[]; /** Works a piece. */ piece?: number; signal?: AbortSignal; progress?: (part: number) => void }
export interface Exported {
  file: Blob; name: string; /** Works of the library in it, and works only read. */ works: number; others: number; /** Of the library, but Mihon cannot show them: no source has them. They come back when the file is read here. */ without: { key: string; title: string }[];
  size: number;
}
/** The whole library, hidden works too: as with the app's own backup, nothing may be missing when 18+ is switched on
 *  again. `without` names only what may be shown (`show`). */
export async function exportBackup(d: ExportDeps, show: (w: Work) => boolean = mayList): Promise<Exported> {
  const k = d.keep, now = d.now ?? Date.now(), piece = d.piece ?? 40; const lib = d.library.all().filter((e) => !never(e.work)), cats = d.library.categories(), at = new Map(cats.map((c, i) => [c.name, i])), nameOfCat = new Map(cats.map((c) => [c.id, c.name])); const o = new Out(), used = new Set<string>(); const out = { works: 0, others: 0, without: [] as Exported['without'] };
  // (Beside the library: what a backup brought and waits, and works opened here without being added.)
  const mine = new Set(lib.map((e) => e.workKey)), beside = new Map<string, { work: Work; m: MarksData; at: number; last?: LibraryEntry['last']; marks?: string[]; out?: string[] }>(); for (const [key, s] of await k.many<Seen | SeenAt>('seen:')) if (isSeen(s) && !mine.has(key)) beside.set(key, { work: s.w, m: s.m, at: s.at, last: s.last, marks: s.marks, out: s.out });
  for (const b of d.library.beside()) { const had = beside.get(b.key); if (had) { const m = new ReadMarks(had.m); m.join(new ReadMarks(b.marks)); had.m = m.data(); if (b.last && (!had.last || b.last.at > had.last.at)) had.last = b.last; } else beside.set(b.key, { work: b.work, m: b.marks, at: b.at, ...(b.last ? { last: b.last } : {}) }); }
  const jobs: { key: string; e?: LibraryEntry }[] = [...lib.map((e) => ({ key: e.workKey, e })), ...[...beside].filter(([, b]) => !never(b.work)).map(([key]) => ({ key }))]; const loose: Own[] = [];
  async function* body(): AsyncGenerator<Uint8Array> {
    const sorts = shelfPrefs.get(k.profile).catSort; cats.forEach((c, i) => { const s = sorts[c.id], by = s && Object.entries(SORT).find(([, x]) => x === s.by)?.[0]; o.msg(2, (m) => { m.str(1, c.name).int(2, i).int(3, i + 1).int(100, by ? Number(by) | (s.desc ? 0 : ASCENDING) : ASCENDING); }); }); yield o.take();
    for (let i = 0; i < jobs.length; i += piece) {
      d.signal?.throwIfAborted(); const part = jobs.slice(i, i + piece), recs = await k.some<unknown>(part.flatMap((j) => [`info:${j.key}`, `known:${j.key}`, `hist:${j.key}`, `addr:${j.key}`]));
      for (const j of part) {
        const b = j.e ? undefined : beside.get(j.key)!, get = <T>(x: string): T | undefined => recs.get(`${x}:${j.key}`) as T | undefined; const full = j.e ? (await d.full?.(j.key).catch(() => null)) ?? j.e.work : b!.work; const work = { ...full, key: j.key }; const { applied: _a, appliedVolumes: _v, ...al } = (j.e?.al ?? {}) as Record<string, unknown>;
        const marks = j.e ? marksIn(j.e.readKeys) : new ReadMarks(b!.m); const r: Rec = { key: j.key, work, kept: !!j.e, at: j.e?.addedAt ?? b!.at, marks, data: marks.data(), cats: (j.e?.category ?? []).map((c) => nameOfCat.get(c)).filter((c): c is string => !!c), ...(j.e?.last ?? b?.last ? { last: j.e?.last ?? b!.last } : {}), ...(j.e ? { entry: { ...j.e, ...(j.e.al ? { al: al as LibraryEntry['al'] } : {}) } } : {}), info: j.e ? get<WorkInfo>('info') ?? {} : { ...(b!.marks?.length ? { marks: b!.marks } : {}), ...(b!.out?.length ? { groupsOut: b!.out } : {}) }, known: j.e ? get<KnownChapter[]>('known') ?? [] : [], hist: get<HistWork>('hist'), addr: get<Addresses>('addr') ?? {} };
        if (write(o, r, at)) { for (const p of placesOf(work)) used.add(p.source); if (show(work)) { if (j.e) out.works++; else out.others++; } } else { loose.push(ownOf(r)); if (j.e && show(work)) out.without.push({ key: j.key, title: shownTitle(work) }); }
      }
      yield o.take(); d.progress?.((i + part.length) / jobs.length); await new Promise((r) => setTimeout(r, 0));
    }
    const names = (await k.get<Record<string, { name: string; lang?: string }>>('names')) ?? {}, here = new Map((d.sources ?? []).map((s) => [s.id, s])); for (const id of used) o.msg(101, (m) => { m.str(1, here.get(id)?.name ?? names[id]?.name ?? '').id(2, id).text(3, here.get(id)?.lang ?? names[id]?.lang); });
    // (A repository without the key it signs with would only be in the way of the right one.)
    for (const s of d.stores ?? []) if (s.key && /^https:\/\//i.test(s.url)) o.msg(106, (m) => { m.str(1, s.url).str(2, s.name).str(4, '').str(5, s.key!); }); for (let i = 0; i < loose.length; i += 500) o.str(OURS, JSON.stringify(loose.slice(i, i + 500))); yield o.take();
  }
  const it = body(); const raw = new ReadableStream<Uint8Array>({ async pull(c) { try { for (;;) { const x = await it.next(); if (x.done) { c.close(); return; } if (x.value.length) { c.enqueue(x.value); return; } } } catch (e) { c.error(e); } } });
  const packed = typeof CompressionStream === 'function' ? raw.pipeThrough(new CompressionStream('gzip') as ReadableWritablePair<Uint8Array, Uint8Array>) : raw; const file = await new Response(packed as ReadableStream<Uint8Array<ArrayBuffer>>).blob();
  // (With the time: a second one of the same day, or another profile's, does not take the place of the first.)
  const day = new Date(now - new Date(now).getTimezoneOffset() * 6e4).toISOString().slice(0, 19).replace('T', '_').replace(/:/g, '-');
  return { file, name: `manga_${day}.tachibk`, ...out, size: file.size };
}
/** With this profile's library and records. */
export async function exportFor(profile = activeId(), o: Partial<ExportDeps> = {}, show?: (w: Work) => boolean): Promise<Exported> { const L = await import('./library'); return exportBackup({ library: L.libraryOf(profile), keep: keep(profile), full: fullOf(L, profile), ...o }, show); }
