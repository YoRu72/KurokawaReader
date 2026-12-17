// A computer's player layout saved per slot: every part and tool of the bars in any of the seven slots, in any order,
// or hidden; the shells to start from (classic, centred, compact left, minimal) and the reader's own saved profiles.
// Pure: controls.ts reads the layout from it, the over-video editor (pc/layoutEditor.ts) writes it.
export type PlayerSlot = 'top-left' | 'top-right' | 'seek-leading' | 'seek-trailing' | 'bottom-left' | 'bottom-center' | 'bottom-right';
export interface PcPlace { id: string; slot: PlayerSlot; order: number; hidden?: boolean }
export interface PcProfile { id: string; name: string; places: PcPlace[] }
export const SLOTS: readonly PlayerSlot[] = ['top-left', 'top-right', 'seek-leading', 'seek-trailing', 'bottom-left', 'bottom-center', 'bottom-right'];
/** The bars' own parts (not tools of the registry). */
export const FIXED_IDS: readonly string[] = ['back', 'title', 'subs-menu', 'audio-menu', 'batch', 'clock', 'more', 'time-start', 'time-end', 'lock', 'prev', 'seek-back', 'play-pause', 'seek-forward', 'next', 'volume', 'custom', 'tools-grid', 'fullscreen'];
/** Never hidden: the way out of the player, and the tools grid — the way back to this editor. */
export const KEEP: readonly string[] = ['back', 'tools-grid'];
export const PRESET_IDS = ['classic', 'centred', 'left', 'minimal'] as const;
export type PresetId = typeof PRESET_IDS[number];

const isSlot = (s: unknown): s is PlayerSlot => typeof s === 'string' && (SLOTS as readonly string[]).includes(s);

/** A saved layout made whole: unknown slots and repeated ids dropped, a part it lacks put where `base` has it (a
 *  new version's part appears), the parts that must stay shown shown. A tool it lacks stays hidden. */
export function sanitizeSlots(saved: unknown, base: PcPlace[]): PcPlace[] {
  const out: PcPlace[] = []; const seen = new Set<string>();
  for (const c of Array.isArray(saved) ? saved : []) {
    const x = c as Partial<PcPlace> | null;
    if (!x || typeof x.id !== 'string' || !x.id || seen.has(x.id) || !isSlot(x.slot)) continue;
    seen.add(x.id); out.push({ id: x.id, slot: x.slot, order: Number.isFinite(x.order) ? Number(x.order) : 0, ...(x.hidden && !KEEP.includes(x.id) ? { hidden: true } : {}) });
  }
  for (const b of base) if (FIXED_IDS.includes(b.id) && !seen.has(b.id)) { seen.add(b.id); out.push({ ...b }); }
  return out;
}

/** Moves `id` into `slot` before `beforeId` (at the end when null), the slot renumbered; 'hidden' hides it (a part
 *  that must stay shown is left). An id not in the layout yet — a hidden tool — joins it. */
export function placeControl(places: PcPlace[], id: string, slot: PlayerSlot | 'hidden', beforeId: string | null): PcPlace[] {
  if (id === beforeId) return places;
  const moving = places.find((c) => c.id === id) ?? { id, slot: 'bottom-right' as PlayerSlot, order: 0, hidden: true };
  const all = places.some((c) => c.id === id) ? places : [...places, moving];
  if (slot === 'hidden') return KEEP.includes(id) || moving.hidden ? all : all.map((c) => (c.id === id ? { ...c, hidden: true } : c));
  // (Hidden places keep their slot, so they are never peers of the drop.)
  const peers = all.filter((c) => c.slot === slot && c.id !== id && !c.hidden).sort((a, b) => a.order - b.order);
  const at = beforeId ? peers.findIndex((c) => c.id === beforeId) : -1;
  const ordered = [...peers]; ordered.splice(at < 0 ? ordered.length : at, 0, { ...moving, slot });
  const orderOf = new Map(ordered.map((c, i) => [c.id, i * 10]));
  return all.map((c) => { const o = orderOf.get(c.id); if (o === undefined) return c; if (c.id !== id) return { ...c, order: o }; const n: PcPlace = { id, slot, order: o }; return n; });
}

/** One step along its slot (−1 earlier, +1 later), for the keyboard and the inspector's arrows. */
export function moveInSlot(places: PcPlace[], id: string, dir: -1 | 1): PcPlace[] {
  const me = places.find((c) => c.id === id && !c.hidden); if (!me) return places;
  const peers = places.filter((c) => c.slot === me.slot && !c.hidden).sort((a, b) => a.order - b.order);
  const i = peers.findIndex((c) => c.id === id); const j = i + dir; if (j < 0 || j >= peers.length) return places;
  return placeControl(places, id, me.slot, dir < 0 ? peers[j].id : peers[j + 1]?.id ?? null);
}

/** The same layout, whatever the order of its entries and the numbers of its orders. */
export function layoutKey(places: PcPlace[]): string {
  return SLOTS.map((s) => `${s}:${places.filter((c) => c.slot === s && !c.hidden).sort((a, b) => a.order - b.order).map((c) => c.id).join()}`).join('|');
}

/** A shell: the listed slots in order; every other part hidden (the tools grid and back always kept). */
function shell(spec: Partial<Record<PlayerSlot, string[]>>): PcPlace[] {
  const out: PcPlace[] = []; for (const s of SLOTS) (spec[s] ?? []).forEach((id, i) => out.push({ id, slot: s, order: i * 10 }));
  const have = new Set(out.map((c) => c.id));
  for (const id of FIXED_IDS) if (!have.has(id)) out.push(KEEP.includes(id) ? { id, slot: id === 'back' ? 'top-left' : 'bottom-right', order: 990 } : { id, slot: 'bottom-right', order: 999, hidden: true });
  return out;
}
/** The shells to start from: `classic` is the app's own (from the bar's prefs, given); `centred` the transport in the
 *  middle, the volume left, the menus and tools right; `left` play, volume and the times on the left, full screen on
 *  top; `minimal` back and title, play and the times, the tools grid and full screen. */
export function presetPlaces(id: PresetId, classic: PcPlace[]): PcPlace[] {
  if (id === 'classic') return classic.map((c) => ({ ...c }));
  if (id === 'centred') return shell({ 'top-left': ['back', 'title'], 'top-right': ['batch', 'clock', 'more'], 'seek-leading': ['time-start'], 'seek-trailing': ['time-end'],
    'bottom-left': ['volume', 'lock'], 'bottom-center': ['prev', 'seek-back', 'play-pause', 'seek-forward', 'next'],
    'bottom-right': ['custom', 'audio-menu', 'subs-menu', 'speed', 'frames', 'cut', 'shot', 'pip', 'tools-grid', 'fullscreen'] });
  if (id === 'left') return shell({ 'top-left': ['back', 'title'], 'top-right': ['fullscreen', 'clock', 'more'],
    'bottom-left': ['play-pause', 'volume', 'time-start', 'time-end'], 'bottom-center': ['prev', 'seek-back', 'seek-forward', 'next'],
    'bottom-right': ['speed', 'audio-menu', 'subs-menu', 'custom', 'shot', 'pip', 'tools-grid'] });
  return shell({ 'top-left': ['back', 'title'], 'seek-leading': ['time-start'], 'seek-trailing': ['time-end'], 'bottom-left': ['play-pause'], 'bottom-right': ['subs-menu', 'tools-grid', 'fullscreen'] });
}

/** Saved profiles read back: a name and a layout each, ids unique, at most 30. */
export function sanitizeProfiles(saved: unknown, base: PcPlace[]): PcProfile[] {
  const out: PcProfile[] = []; const ids = new Set<string>();
  for (const p of Array.isArray(saved) ? saved : []) {
    const x = p as Partial<PcProfile> | null;
    if (!x || typeof x.id !== 'string' || ids.has(x.id) || typeof x.name !== 'string' || !x.name.trim()) continue;
    ids.add(x.id); out.push({ id: x.id, name: x.name.trim().slice(0, 40), places: sanitizeSlots(x.places, base) });
    if (out.length >= 30) break;
  }
  return out;
}
