// Many single lookups made into a few requests: the keys asked for within `wait` ms are gathered and asked for together
// (at most `max` a request); the same key asked twice is asked once. A caller that stops waiting (its signal) is let go;
// the request goes on for the others — and once no caller of it is left, its own signal ends (a request still waiting in
// the queue is then never sent). `quick` when every caller of it asked for that.
export interface BatchOpts { signal?: AbortSignal; prio?: number; quick?: boolean; /** Told how long the request waits (ms; 0 once it goes). */ onWait?: (ms: number) => void }
export function makeBatcher<K, V>(run: (keys: K[], o: { signal: AbortSignal; prio: number; quick: boolean; onWait: (ms: number) => void }) => Promise<Map<K, V>>, o: { wait: number; max: number; missing: (k: K) => Error; cancelled: () => Error }): (k: K, r?: BatchOpts) => Promise<V> {
  type W = { ok: (v: V) => void; no: (e: unknown) => void; prio: number; quick: boolean; gone: boolean; left?: () => void; onWait?: (ms: number) => void };
  let open: Map<K, W[]> | null = null;
  const send = (ws: Map<K, W[]>): void => {
    // (Keys whose callers have all gone meanwhile are not asked for.)
    const keys = [...ws.keys()].filter((k) => ws.get(k)!.some((w) => !w.gone));
    for (let i = 0; i < keys.length; i += o.max) {
      const part = keys.slice(i, i + o.max); const all = part.flatMap((k) => ws.get(k)!); const ctl = new AbortController();
      for (const w of all) w.left = () => { if (all.every((x) => x.gone)) ctl.abort(); };
      const here = all.filter((w) => !w.gone);
      run(part, { signal: ctl.signal, prio: Math.min(...here.map((w) => w.prio)), quick: here.every((w) => w.quick), onWait: (ms) => { for (const w of all) if (!w.gone) w.onWait?.(ms); } })
        .then((got) => { for (const x of part) { const v = got.get(x); for (const w of ws.get(x)!) { if (v !== undefined) w.ok(v); else w.no(o.missing(x)); } } }, (e) => { for (const w of all) w.no(e); });
    }
  };
  return (k, r = {}) => new Promise<V>((ok, no) => {
    if (r.signal?.aborted) { no(o.cancelled()); return; }
    if (!open) { const b = open = new Map<K, W[]>(); setTimeout(() => { open = null; send(b); }, o.wait); }
    const w: W = { ok, no, prio: r.prio ?? 1, quick: !!r.quick, gone: false, onWait: r.onWait };
    const ws = open.get(k) ?? []; ws.push(w); open.set(k, ws);
    r.signal?.addEventListener('abort', () => { w.gone = true; no(o.cancelled()); w.left?.(); }, { once: true });
  });
}
