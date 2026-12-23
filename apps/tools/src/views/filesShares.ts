// How a storage is shared out (pure): what each kind of file takes, what the system and the apps keep for themselves —
// the used room the file index found no file for — and what is free, as the parts of one bar in a fixed order.
export const SHARE_KINDS = ['image', 'video', 'audio', 'doc', 'archive', 'apk', 'other'] as const;
export type ShareKind = (typeof SHARE_KINDS)[number] | 'system' | 'used';
export interface KindSize { kind: string; size: number; count: number }
export interface Part { kind: ShareKind; size: number; count: number; /** Of the whole bar, 0…1. */ share: number }
/** `total` and `free` as the storage says; `kinds` null until the index knows: then only used and free. */
export function shares(total: number | undefined, free: number | undefined, kinds: KindSize[] | null): { parts: Part[]; used: number; total: number } {
  const have = !!total && total > 0 && free !== undefined; const found = (kinds ?? []).reduce((a, k) => a + Math.max(0, k.size), 0);
  const all = have ? total! : found; const used = have ? Math.max(0, total! - free!) : found; if (!(all > 0)) return { parts: [], used: 0, total: 0 };
  if (!kinds) return { parts: used ? [{ kind: 'used', size: used, count: 0, share: used / all }] : [], used, total: all };
  const by = new Map(kinds.map((k) => [k.kind, k])); const parts: Part[] = SHARE_KINDS.map((k) => ({ kind: k as ShareKind, size: Math.max(0, by.get(k)?.size ?? 0), count: by.get(k)?.count ?? 0, share: 0 }));
  if (have) parts.push({ kind: 'system', size: Math.max(0, used - found), count: 0, share: 0 });
  // (A storage that counts its used room more tightly than the files' own sizes add up to: never a bar longer than itself.)
  const sum = parts.reduce((a, p) => a + p.size, 0); const fit = have && sum > used && sum > 0 ? used / sum : 1;
  return { parts: parts.filter((p) => p.size > 0).map((p) => ({ ...p, share: (p.size * fit) / all })), used, total: all };
}
