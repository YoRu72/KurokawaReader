// A work's key gets better when a catalogue answers later. What was kept here under an older key is found and brought
// along, joined with what is under the new one already: no note, mark or day of reading is lost on the way.
import { joinHist, type HistWork } from './history';
import { keep, type Keep, type Op } from './keep';
import { infos, joinKnown, tellCover, type KnownChapter, type WorkInfo } from './known';
import { joinAddresses, type Addresses } from './seen';
import type { Said, Watched } from './updates';
import type { Work } from './types';
import { keysOf } from './works';

const JOIN: Record<string, (now: never, old: never) => unknown> = {
  'info:': (n: WorkInfo, o: WorkInfo): WorkInfo => ({ ...o, ...n, ...(n.marks || o.marks ? { marks: [...new Set([...(o.marks ?? []), ...(n.marks ?? [])])] } : {}), ...(n.note && o.note && n.note !== o.note ? { note: `${n.note}\n\n${o.note}` } : {}), from: { ...o.from, ...n.from } }),
  'known:': (n: KnownChapter[], o: KnownChapter[]): KnownChapter[] => joinKnown(o, n, false),
  'hist:': (n: HistWork, o: HistWork): HistWork => joinHist(n, o),
  'addr:': (n: Addresses, o: Addresses): Addresses => joinAddresses(n, o),
  'told:': (n: Said, o: Said): Said => ({ ...o, ...n }),
  'watch:': (n: Watched, o: Watched): Watched => ({ ...n, wishes: [...n.wishes, ...o.wishes] }),
};
export async function adopt(older: readonly string[], to: string, k: Keep = keep()): Promise<void> {
  const ops: Op[] = [], cover = (await k.get<WorkInfo>(`info:${to}`))?.cover;
  for (const kind of Object.keys(JOIN)) { let now = await k.get(kind + to), did = false; for (const from of older) { if (from === to) continue; const old = await k.get(kind + from); if (old === undefined) continue; ops.push([kind + from, undefined]); now = now === undefined ? old : JOIN[kind](now as never, old as never); did = true; } if (did) ops.push([kind + to, now]); }
  await k.write(ops); const now = ops.find(([x]) => x === `info:${to}`)?.[1] as WorkInfo | undefined; if (now?.cover && now.cover !== cover) tellCover(to);
}
/** The records of these works, found by any key they ever had. */
export async function infosFor(entries: readonly { workKey: string; work: Work }[], k: Keep = keep()): Promise<Map<string, WorkInfo>> {
  const all = await infos(k); const used = new Set(entries.map((e) => e.workKey));
  for (const e of entries) { const old = keysOf(e.work).filter((x) => !used.has(x) && all.has(x)); if (!old.length) continue; await adopt(old, e.workKey, k); all.set(e.workKey, (await k.get<WorkInfo>(`info:${e.workKey}`)) ?? {}); for (const x of old) all.delete(x); }
  return all;
}
