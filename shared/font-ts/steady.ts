// The font fetch on a bad link, laid over the paced network (queue.ts: each try waits its host's turn): a page whose
// request broke is asked once more; a file whose download broke is fetched in pieces, each kept as it comes and tried
// again by itself, so a dropped connection costs one piece and not the whole file. A source that does not do pieces
// sends the whole file again. A slow page is not waited for twice: the other sources go on meanwhile.
import type { Net, Part } from './fetcher';
import type { Clock } from './queue';

export const PIECE = 512 << 10;
/** Tries of one piece before the download is given up. */
export const TRIES = 4;
const SLOW = /timeout/i; const FINAL = /stopped|redirect not readable/i;
const said = (e: unknown): string => String((e as Error)?.message ?? e);

/** `stop`: the font is no longer wanted (another source had it); `told`: how far a file in pieces has come. */
export function steady(net: Net, o: { sleep: Clock['sleep']; online(): boolean; stop?(): boolean; told?(got: number, total: number): void }): Net {
  const over = (e: unknown): boolean => FINAL.test(said(e)) || !o.online() || !!o.stop?.();
  const pieces = async (url: string, max: number): Promise<Awaited<ReturnType<Net['bytes']>>> => {
    const got: Uint8Array[] = []; let n = 0; let total = 0;
    for (;;) {
      const part: Part = { from: n, to: n + PIECE - 1 }; let r: Awaited<ReturnType<Net['bytes']>> | null = null;
      for (let i = 1; !r; i++) {
        try { r = await net.bytes(url, Math.max(max, PIECE), part); if ((r.status === 502 || r.status === 503 || r.status === 504) && i < TRIES) { r = null; throw new Error('busy'); } }
        catch (e) { if (i >= TRIES || over(e)) throw e; await o.sleep(1000 * 2 ** (i - 1)); }
      }
      // (Not a piece: the whole file, a redirect or a refusal — the caller's to read.)
      if (r.status !== 206) return n && r.status !== 200 ? Promise.reject(new Error(`piece ${r.status}`)) : r;
      if (!r.bytes.length || (total && r.total && r.total !== total)) throw new Error('piece');
      total = r.total ?? 0; got.push(r.bytes); n += r.bytes.length; if (total) o.told?.(n, total);
      if ((total ? n >= total : r.bytes.length < PIECE) || Math.max(n, total) >= max) {
        // (Over the cap: as long as the cap, which the caller reads as too big.)
        if (Math.max(n, total) >= max) return { ...r, status: 200, bytes: new Uint8Array(max) };
        const all = new Uint8Array(n); let at = 0; for (const b of got) { all.set(b, at); at += b.length; } return { ...r, status: 200, bytes: all };
      }
    }
  };
  return {
    text: async (url) => {
      try { const r = await net.text(url); if (r.status !== 502 && r.status !== 504) return r; } catch (e) { if (SLOW.test(said(e)) || over(e)) throw e; }
      await o.sleep(1200); if (o.stop?.()) throw new Error('stopped'); return net.text(url);
    },
    bytes: async (url, max = (40 << 20) + 1) => {
      try { const r = await net.bytes(url, max); if (r.status !== 502 && r.status !== 504) return r; } catch (e) { if (over(e)) throw e; }
      return pieces(url, max);
    },
  };
}
