import { onPolicyChange } from './policy';

type Kind = 'search' | 'work';
interface Left { key: string; what: unknown; stop: () => void; timer: ReturnType<typeof setTimeout> }
const LEFT = 5 * 60_000; const left = new Map<Kind, Left>(); let wired = false;
export function letGo(kind: Kind): void { const l = left.get(kind); if (!l) return; left.delete(kind); clearTimeout(l.timer); l.stop(); }
export function leaveOn(kind: Kind, key: string, what: unknown, stop: () => void): void {
  if (!wired) { wired = true; onPolicyChange(() => { letGo('search'); letGo('work'); }); } letGo(kind); left.set(kind, { key, what, stop, timer: setTimeout(() => letGo(kind), LEFT) });
}
export function takeUp<T>(kind: Kind, keys: readonly string[]): T | null { const l = left.get(kind); if (!l) return null; if (!keys.includes(l.key)) { letGo(kind); return null; } left.delete(kind); clearTimeout(l.timer); return l.what as T; }
