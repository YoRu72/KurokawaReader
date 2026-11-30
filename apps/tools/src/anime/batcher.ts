// Many single lookups made into a few requests: the keys asked for within `wait` ms are gathered and asked for together
// (at most `max` a request); the same key asked twice is asked once. A caller that stops waiting (its signal) is let go;
// the request goes on for the others.
export function makeBatcher<K, V>(run: (keys: K[], prio: number) => Promise<Map<K, V>>, o: { wait: number; max: number; missing: (k: K) => Error; cancelled: () => Error }): (k: K, r?: { signal?: AbortSignal; prio?: number }) => Promise<V> {
  type W = { ok: (v: V) => void; no: (e: unknown) => void };
  let open: { ws: Map<K, W[]>; prio: number } | null = null;
  return (k, r = {}) => new Promise<V>((ok, no) => {
    if (r.signal?.aborted) { no(o.cancelled()); return; }
    if (!open) {
      const b = open = { ws: new Map<K, W[]>(), prio: 2 };
      setTimeout(() => {
        open = null; const keys = [...b.ws.keys()];
        for (let i = 0; i < keys.length; i += o.max) {
          const part = keys.slice(i, i + o.max);
          run(part, b.prio).then((got) => { for (const x of part) { const v = got.get(x); for (const w of b.ws.get(x)!) { if (v !== undefined) w.ok(v); else w.no(o.missing(x)); } } },
            (e) => { for (const x of part) for (const w of b.ws.get(x)!) w.no(e); });
        }
      }, o.wait);
    }
    open.prio = Math.min(open.prio, r.prio ?? 1);
    const ws = open.ws.get(k) ?? []; ws.push({ ok, no }); open.ws.set(k, ws);
    r.signal?.addEventListener('abort', () => no(o.cancelled()), { once: true });
  });
}
