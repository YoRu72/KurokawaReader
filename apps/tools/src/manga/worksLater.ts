// Thousands of entries sorted into works at once takes seconds on a phone: done in a worker, so that the page keeps
// moving; without one, here.
import type { WorkFacts } from './types';
import type { HandLinks } from './works';
import { group, type Grouped } from './worksWorker';

export async function groupLater(facts: readonly WorkFacts[], hand: HandLinks, signal?: AbortSignal): Promise<Grouped> {
  if (facts.length > 150 && typeof Worker !== 'undefined') try {
    const w = new Worker(new URL('./mangaworks.js', import.meta.url));
    try {
      return await new Promise<Grouped>((res, rej) => {
        signal?.addEventListener('abort', () => rej(signal.reason as Error), { once: true }); w.onerror = () => rej(new Error('worker'));
        w.onmessage = (e: MessageEvent<Grouped | null>) => { if (e.data) res(e.data); else rej(new Error('worker')); }; w.postMessage({ facts, hand });
      });
    } finally { w.terminate(); }
  } catch { signal?.throwIfAborted(); /* (no worker here) */ }
  return group(facts, hand);
}
