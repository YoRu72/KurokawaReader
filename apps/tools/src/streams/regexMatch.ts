// A user's pattern matched against the streams' texts away from the page: in a worker of its own, ended when its
// time budget runs out — a pattern that would take ages on some text cannot freeze the app. Where there are no
// workers (the tests' Node), it runs here; the pattern has passed the checks in pick.ts by then.
export const MATCH_BUDGET_MS = 400;
/** The worker's whole code. */
export const WORKER_SOURCE = `self.onmessage = function (e) { var d = e.data || {}; var re; try { re = new RegExp(String(d.pattern), 'i'); } catch (x) { self.postMessage({ error: 'invalid' }); return; } var out = []; for (var i = 0; i < d.texts.length; i++) out.push(re.test(String(d.texts[i]))); self.postMessage({ hits: out }); };`;
let url: string | null = null;
/** Which texts the pattern matches (case-insensitive); fails with «slow» past the budget, «invalid» for a bad pattern. */
export function matchTexts(pattern: string, texts: string[], budgetMs = MATCH_BUDGET_MS): Promise<boolean[]> {
  if (!texts.length) return Promise.resolve([]);
  const W = (globalThis as { Worker?: typeof Worker }).Worker;
  if (!W) { let re: RegExp; try { re = new RegExp(pattern, 'i'); } catch { return Promise.reject(new Error('invalid')); } return Promise.resolve(texts.map((x) => re.test(x))); }
  return new Promise((resolve, reject) => {
    let w: Worker;
    try { url ??= URL.createObjectURL(new Blob([WORKER_SOURCE], { type: 'text/javascript' })); w = new W(url); } catch (e) { reject(e instanceof Error ? e : new Error(String(e))); return; }
    const tm = setTimeout(() => { w.terminate(); reject(new Error('slow')); }, budgetMs);
    w.onmessage = (ev: MessageEvent) => { clearTimeout(tm); w.terminate(); const d = ev.data as { hits?: boolean[]; error?: string }; if (d?.hits) resolve(d.hits); else reject(new Error(d?.error ?? 'invalid')); };
    w.onerror = (ev) => { ev.preventDefault?.(); clearTimeout(tm); w.terminate(); reject(new Error('invalid')); };
    w.postMessage({ pattern, texts });
  });
}
