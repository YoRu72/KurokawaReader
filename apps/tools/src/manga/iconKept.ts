// The picture of an extension, kept on the device: asked for once for each version of it, when a screen first shows it, and
// drawn from the kept bytes from then on, without a connection too. One is kept for each extension. A newer version is drawn
// with the old picture until its own has come, and goes on with it when there is none. They have an account of their own in
// bytes (storage/bounds.ts `icons`); what nobody looked at for longest goes first, so that those of the extensions in use
// stay. Which extensions may be shown at all is asked before (policy.ts sourcesAllowed): nothing here is drawn by itself.
import { db } from '../db';

/** What every record of an extension or of one of its sources has. Without an address there is only what is kept. */
export interface Iconed { icon?: string; pkg?: string; version?: number }
/** `n`: that version has no picture there, as was seen then. */
interface Kept { v: number; b?: Blob; n?: [version: number, at: number] }
const PRE = 'mgi:', AGAIN = 7 * 864e5, REST = 5 * 60_000, WIDE = 144, LARGE = 24_000, HANDS = 160;
const keyOf = (s: Iconed): string => s.pkg || s.icon || ''; const versionOf = (s: Iconed): number => s.version ?? 0;

/** Addresses the page can show, shared by all who draw the same one; the last `HANDS` of them, for a list of all extensions
 *  goes by with more than a thousand. (A picture that is drawn stays drawn when its address is let go.) */
const hands = new Map<string, { v: number; src: string }>();
function take(key: string, v: number, src: string): string {
  drop(key); hands.set(key, { v, src }); if (hands.size > HANDS) drop(hands.keys().next().value!); return src;
}
function drop(key: string): void { const had = hands.get(key); if (!had) return; hands.delete(key); URL.revokeObjectURL(had.src); }
/** The address of its picture, when it is in hand already. */
export function iconHere(s: Iconed): string | undefined {
  const key = keyOf(s), had = hands.get(key); if (!had || had.v < versionOf(s)) return undefined; hands.delete(key); hands.set(key, had); return had.src;
}
/** As much of it as is ever drawn (44 points): some lists give the picture of a shop. */
async function small(b: Blob): Promise<Blob> { if (b.size <= LARGE) return b; try { return (await (await import('./coverLook')).lookAt(b, WIDE, LARGE)).small; } catch { return b; } }

const asking = new Map<string, Promise<string | undefined>>(), rests = new Map<string, number>();
/** Fetched and kept. `undefined`: there is none, or nobody answers now. */
function ask(key: string, v: number, url: string, had: Kept | undefined): Promise<string | undefined> {
  // (Of a kind that is not kept, or a host that answers only the page: drawn as it stands there.)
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
/** Told the address of its picture: the kept one at once, and once more when a newer version of the extension has another. */
export async function iconFor(s: Iconed, on: (src: string) => void): Promise<void> {
  const key = keyOf(s), v = versionOf(s); if (!key) return; const now = iconHere(s); if (now) { on(now); return; }
  const x = await db.getMeta<Kept>(PRE + key).catch(() => undefined), had = x && typeof x === 'object' ? x : undefined, b = had?.b instanceof Blob && had.b.size ? had.b : undefined;
  const again = iconHere(s); if (again) { on(again); return; } if (b) on(hands.get(key)?.v === had!.v ? hands.get(key)!.src : take(key, had!.v, URL.createObjectURL(b)));
  if (!s.icon || (b && had!.v >= v) || (had?.n && had.n[0] >= v && Date.now() - had.n[1] < AGAIN)) return; const src = await ask(key, v, s.icon, had); if (src) on(src);
}
