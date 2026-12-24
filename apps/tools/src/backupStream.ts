// The app's backup with the Manga library in it: packed, and written and read a piece at a time, for a thousand works with
// their chapter lists are fifty megabytes of words. Unpacked it is the same file as ever (backup.ts) with one more field,
// `works` (manga/backupWorks.ts), one record to a line: an older version of the app that is given it unpacked passes that
// field by, and a file an older version wrote is read as it always was.
// (After Mihon's BackupCreator.kt and BackupRestorer.kt: the works one after another through a compressing stream, and in
// again in small portions.)
import { sectionedBackupText, readAnyBackup, type ReadBackup, type SectionedBackup, type SectionKey } from './backup';
import { keyFor, registry } from './library/profiles';
import { carriedKey, keep, putKeep, startKeep } from './manga/keep';
import { canPack, isPacked, packing, unpacking } from './storage/gz';

const breath = (): Promise<void> => new Promise((r) => { setTimeout(r, 0); });
/** Whether there is anything of the Manga library to carry: without it the backup is the plain file it always was. */
export async function hasLibrary(): Promise<boolean> { if (!canPack) return false; for (const p of registry().list) if ((await keep(p.id).keys('')).some(carriedKey)) return true; return registry().list.some((p) => { try { return Object.keys((JSON.parse(localStorage.getItem(keyFor('kt.manga.lib', p.id)) ?? '{}') as { e?: object }).e ?? {}).length > 0; } catch { return false; } }); }
async function* body(version: string, chosen: SectionKey[], count: (n: number) => void): AsyncGenerator<string> {
  const j = JSON.parse(sectionedBackupText(version, chosen)) as SectionedBackup, kept = await (await import('./backupKept')).keptFor(j.data, true); yield `${JSON.stringify({ ...j, lines: 1, ...(kept ? { kept } : {}) }).slice(0, -1)},\n"manga":{\n`;
  let first = true; for (const p of registry().list) { const k = keep(p.id), keys = (await k.keys('')).filter(carriedKey); if (!keys.length) continue; yield `${first ? '' : ',\n'}${JSON.stringify(p.id)}:{\n`; first = false; let n = 0; for (let i = 0; i < keys.length; i += 40) { let s = ''; for (const [key, v] of await k.some<unknown>(keys.slice(i, i + 40))) s += `${n++ ? ',\n' : ''}${JSON.stringify(key)}:${JSON.stringify(v)}`; yield s; await breath(); } yield '\n}'; }
  yield `${first ? '' : '\n'}},\n"works":[\n`; let n = 0, s = ''; for await (const w of (await import('./manga/backupWorks')).worksOut()) { s += `${n++ ? ',\n' : ''}${JSON.stringify(w)}`; if (s.length > 200_000) { yield s; s = ''; count(n); await breath(); } } yield `${s}\n]}\n`; count(n);
}
/** The backup of the chosen sections, «lists» among them. */
export async function packBackup(version: string, chosen: SectionKey[], count: (n: number) => void = () => undefined): Promise<Blob> {
  const it = body(version, chosen, count), enc = new TextEncoder(); const raw = new ReadableStream<Uint8Array>({ async pull(c) { try { const x = await it.next(); if (x.done) c.close(); else c.enqueue(enc.encode(x.value)); } catch (e) { c.error(e); } } });
  const b = await new Response(raw.pipeThrough(packing()) as ReadableStream<Uint8Array<ArrayBuffer>>).blob(); return new Blob([b], { type: 'application/gzip' });
}

const MOST = 64 * 1024 * 1024; /* (One line: a work with every list of it is a few megabytes at most.) */
async function* linesOf(f: Blob): AsyncGenerator<string> {
  const s = (await isPacked(f)) ? f.stream().pipeThrough(unpacking()) : f.stream(); const r = (s as ReadableStream<Uint8Array>).getReader(), dec = new TextDecoder(); let rest = '';
  try { for (;;) { const x = await r.read(); rest += x.done ? dec.decode() : dec.decode(x.value, { stream: true }); let i = rest.indexOf('\n'), from = 0; for (; i >= 0; i = rest.indexOf('\n', from)) { yield rest.slice(from, i).replace(/\r$/, ''); from = i + 1; } rest = rest.slice(from); if (rest.length > MOST) throw new Error('not a backup'); if (x.done) break; } if (rest) yield rest; } finally { void r.cancel().catch(() => undefined); }
}
const HEAD = /^\{"kurokawa":"tools-backup".*"lines":1(?:,.*)?,$/s;
/** A file handed in, of any version: what it holds; of a large one only its first line is read here, the rest by `bring`. */
export async function openBackup(f: Blob): Promise<ReadBackup> {
  const it = linesOf(f), first = await it.next(); await it.return(undefined); if (!first.done && HEAD.test(first.value)) return { ...readAnyBackup(`${first.value.slice(0, -1)}}`), more: f };
  if (f.size > 400 * 1024 * 1024) throw new Error('not a backup'); let text = ''; for await (const l of linesOf(f)) text += `${l}\n`; return readAnyBackup(text);
}
/** The library's records and works out of the file, after its keys were written; what was here is set aside for «Undo
 *  restore». A file cut off gives what it has. How many works. */
export async function bring(f: Blob, told: (n: number) => void = () => undefined): Promise<number> {
  await startKeep(); let at: 'head' | 'manga' | 'works' | 'end' = 'head', profile = '', n = 0, part: [string, unknown][] = []; const flush = async (): Promise<void> => { if (part.length && profile) await putKeep(profile, part); part = []; }; let W: typeof import('./manga/backupWorks') | null = null, mine: ReadonlySet<string> = new Set();
  try {
    for await (const raw of linesOf(f)) {
      const l = raw.endsWith(',') ? raw.slice(0, -1) : raw; if (at === 'head') { if (raw === '"manga":{') at = 'manga'; continue; }
      if (at === 'manga') {
        if (raw === '"works":[') { await flush(); at = 'works'; W = await import('./manga/backupWorks'); mine = W.keysNow(); continue; } const p = /^"(p\d{1,6})":\{$/.exec(raw); if (p) { await flush(); profile = p[1]; continue; } if (/^\}+$/.test(l)) { await flush(); continue; }
        try { part.push(...Object.entries(JSON.parse(`{${l}}`) as object)); } catch { continue; } if (part.length >= 100) await flush(); continue;
      }
      if (at !== 'works' || !W) continue; if (l === ']}') { at = 'end'; continue; } let x: unknown; try { x = JSON.parse(l); } catch { continue; } if (await W.workIn(x, mine).catch(() => false)) { n++; if (n % 20 === 0) { told(n); await breath(); } }
    }
  } catch (e) { if (!n) throw e; } finally { await flush(); }
  // (The small covers of what was brought are fetched by themselves, those in sight first: manga/fill.ts.)
  if (n) try { localStorage.setItem('kt.tmp.mangaFill', '1'); } catch { /* full */ } return n;
}
