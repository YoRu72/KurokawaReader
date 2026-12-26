import { db } from '../db';

export interface Iconed { icon?: string; pkg?: string; version?: number }
interface Kept { v: number; b?: Blob; n?: [version: number, at: number] }
const PRE = 'mgi:', AGAIN = 7 * 864e5, REST = 5 * 60_000, WIDE = 144, LARGE = 24_000, HANDS = 160;
const keyOf = (s: Iconed): string => s.pkg || s.icon || ''; const versionOf = (s: Iconed): number => s.version ?? 0;

const hands = new Map<string, { v: number; src: string }>();
function take(key: string, v: number, src: string): string {
  drop(key); hands.set(key, { v, src }); if (hands.size > HANDS) drop(hands.keys().next().value!); return src;
}
function drop(key: string): void { const had = hands.get(key); if (!had) return; hands.delete(key); URL.revokeObjectURL(had.src); }
export function iconHere(s: Iconed): string | undefined {
  const key = keyOf(s), had = hands.get(key); if (!had || had.v < versionOf(s)) return undefined; hands.delete(key); hands.set(key, had); return had.src;
}
async function small(b: Blob): Promise<Blob> { if (b.size <= LARGE) return b; try { return (await (await import('./coverLook')).lookAt(b, WIDE, LARGE)).small; } catch { return b; } }

const asking = new Map<string, Promise<string | undefined>>(), rests = new Map<string, number>();
function ask(key: string, v: number, url: string, had: Kept | undefined): Promise<string | undefined> {
  const id = `${key}@${v}`, plain = had?.b || !/^https?:/.test(url) ? undefined : url; let p = asking.get(id); if (p) return p; if ((rests.get(id) ?? 0) > Date.now()) return Promise.resolve(plain);
  p = (async () => {
    try {
      const { fetchPicture } = await import('./covers'), b = await small(await fetchPicture(url, { prio: 2 })); void db.setMeta(PRE + key, { v, b } satisfies Kept).catch(() => undefined); return take(key, v, URL.createObjectURL(b));
    } catch (e) {
      const code = (e as { status?: number }).status; if (code === 404 || code === 410) { void db.setMeta(PRE + key, { v: had?.v ?? 0, ...(had?.b ? { b: had.b } : {}), n: [v, Date.now()] } satisfies Kept).catch(() => undefined); return undefined; }
      rests.set(id, code === 200 ? Infinity : Date.now() + REST); return plain;
    } finally { asking.delete(id); }
  })(); asking.set(id, p); return p;
}
export async function iconFor(s: Iconed, on: (src: string) => void): Promise<void> {
  const key = keyOf(s), v = versionOf(s); if (!key) return; const now = iconHere(s); if (now) { on(now); return; }
  const x = await db.getMeta<Kept>(PRE + key).catch(() => undefined), had = x && typeof x === 'object' ? x : undefined, b = had?.b instanceof Blob && had.b.size ? had.b : undefined;
  const again = iconHere(s); if (again) { on(again); return; } if (b) on(hands.get(key)?.v === had!.v ? hands.get(key)!.src : take(key, had!.v, URL.createObjectURL(b)));
  if (!s.icon || (b && had!.v >= v) || (had?.n && had.n[0] >= v && Date.now() - had.n[1] < AGAIN)) return; const src = await ask(key, v, s.icon, had); if (src) on(src);
}
