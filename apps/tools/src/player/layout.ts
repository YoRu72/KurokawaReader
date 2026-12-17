// The phone player's own layout: each region of the screen (top left, top right, the centre, bottom left, bottom right;
// upright: top left, top right, the centre and one bottom row) holds a list of nodes, each a capsule of buttons (a
// group) or a button standing alone; sideways and upright keep separate trees, so an edit in one never changes the
// other. Ported from REX Player (preferences/PlayerLayout.kt, PlayerLayoutOps.kt, PlayerLayoutShare.kt, ControlStyle.kt)
// and adapted: no layout saved yet means the one made from the bar's prefs (bar, topTools, portraitTools), as before.
// Pure: no DOM, no prefs — the chrome (chrome/phone.ts) draws it, the editor (layoutEditor.ts) changes it.

export type Region = 'tl' | 'tr' | 'center' | 'bl' | 'br' | 'ptl' | 'ptr' | 'pcenter' | 'pb';
/** Sideways regions, in their order of de-duplication (the first place of a button wins). */
export const LAND: Region[] = ['tl', 'tr', 'center', 'bl', 'br'];
/** Upright regions, the centre first so the transport claims its buttons before the rows do. */
export const PORT: Region[] = ['pcenter', 'ptl', 'ptr', 'pb'];
/** The regions the editor offers, in the screen's order. */
export const regionsOf = (portrait: boolean): Region[] => (portrait ? ['ptl', 'ptr', 'pcenter', 'pb'] : ['tl', 'tr', 'center', 'bl', 'br']);
export const isPortraitRegion = (r: Region): boolean => r.startsWith('p');

/** A capsule (`g`, its buttons) or a button alone (`b`). */
export interface LNode { id: string; g?: string[]; b?: string }
export type PhoneLayout = Partial<Record<Region, LNode[]>>;

let n = 0;
export const newId = (): string => `n${Date.now().toString(36)}${(n++).toString(36)}`;
const G = (g: string[]): LNode => ({ id: newId(), g });
const B = (b: string): LNode => ({ id: newId(), b });
export const buttonsOf = (nodes: LNode[] | undefined): string[] => (nodes ?? []).flatMap((x) => x.g ?? (x.b ? [x.b] : []));
export const placedIn = (L: PhoneLayout, portrait: boolean): string[] => (portrait ? PORT : LAND).flatMap((r) => buttonsOf(L[r]));

// ---- the layout made from the bar's prefs (what the phone drew before a layout of the reader's own)
/** Which of the bottom capsules a bar tool sits in (REX's defaults: bottom left LOCK_CONTROLS, SCREEN_ROTATION,
 *  PLAYBACK_SPEED; bottom right PICTURE_IN_PICTURE, ASPECT_RATIO, the screenshot). Any other tool joins the middle one. */
const LEFT = ['rotation', 'speed']; const RIGHT = ['pip', 'aspect', 'shot'];
/** Bar tools the phone has as its own buttons already (the lock and the screen's turn, subtitles and audio). */
export const FIXED_TWIN = ['lock', 'rotation', 'subs', 'audio'];
export interface BarLists { bar: string[]; topTools?: string[]; portraitTools?: string[]; abSeparate?: boolean }
/** The bottom bar's tools, in order: the bar's, a portrait screen's own after them, the separate A/B beside Frames/A-B. */
export function barIds(p: BarLists, portrait: boolean): string[] {
  const ids = [...p.bar, ...(portrait ? (p.portraitTools ?? []) : [])];
  // («Separate A/B button»: the old A/B button beside Frame navigation and A/B.)
  if (p.abSeparate && !ids.includes('ab')) { const at = ids.indexOf('frames'); ids.splice(at < 0 ? ids.length : at + 1, 0, 'ab'); }
  return ids;
}
export function derivedLayout(p: BarLists): PhoneLayout {
  const side = (portrait: boolean) => {
    const ids = [...new Set(barIds(p, portrait).filter((id) => !FIXED_TWIN.includes(id)))];
    const left = ids.filter((id) => LEFT.includes(id)); const right = RIGHT.filter((id) => ids.includes(id));
    const mid = ids.filter((id) => !LEFT.includes(id) && !RIGHT.includes(id) && id !== 'skip');
    const bl = [G(['lock', 'turn', ...left]), G(mid), ...(ids.includes('skip') ? [B('skip')] : [])];
    const br = [B('custom'), G([...right, 'grid'])];
    // (Upright, the chapters are the pill above the seek bar: not again in the top capsule.)
    const top = (p.topTools ?? []).filter((id) => !FIXED_TWIN.includes(id) && !(portrait && id === 'chapters') && !ids.includes(id));
    const tr = [G([...top, 'subs', 'audio', 'batch', 'queue', 'more'])];
    const centre = [B('prev'), B('play'), B('next')];
    return { bl, br, tr, centre };
  };
  const l = side(false), u = side(true);
  return { tl: [], tr: l.tr, center: l.centre, bl: l.bl, br: l.br, ptl: [], ptr: u.tr, pcenter: u.centre, pb: [...u.bl, ...u.br] };
}

// ---- buttons that came after a layout could be saved
/** Buttons added to the phone's set after its first saved layouts (the play queue's), each with the buttons it goes
 *  after. A saved layout records which of these it already knew (`knows`, written by the editor and the share text):
 *  one it knew and does not place was taken away on purpose and stays away; one it never knew is put in. */
export const LATE: Record<string, string[]> = { queue: ['batch', 'audio', 'subs'] };
export const LATE_IDS = Object.keys(LATE);
/** A saved layout with the late buttons it never knew put in, each orientation apart: after the first of its
 *  neighbours placed (in that capsule, or alone after that button), else before More, else at the end of the top
 *  right's first capsule, else alone there. */
export function withLate(L0: PhoneLayout, knows: readonly string[] | undefined): PhoneLayout {
  const add = LATE_IDS.filter((id) => !(knows ?? []).includes(id)); if (!add.length) return L0;
  let L = L0;
  for (const portrait of [false, true]) for (const id of add) {
    if (find(L, portrait, id)) continue;
    L = clone(L); const near = LATE[id].map((b) => find(L, portrait, b)).find((x) => !!x) ?? find(L, portrait, 'more');
    const after = !!near && near.node.b !== 'more' && near.node.g?.[near.i] !== 'more';
    if (near && near.i >= 0) near.node.g!.splice(near.i + (after ? 1 : 0), 0, id);
    else if (near) nodes(L, near.r).splice(near.at + (after ? 1 : 0), 0, B(id));
    else { const r: Region = portrait ? 'ptr' : 'tr'; const g = nodes(L, r).find((x) => x.g); if (g) g.g!.push(id); else nodes(L, r).push(B(id)); }
  }
  return L;
}

// ---- edits (REX's PlayerLayoutOps, the editor's set)
const clone = (L: PhoneLayout): PhoneLayout => Object.fromEntries(Object.entries(L).map(([k, v]) => [k, (v ?? []).map((x) => ({ ...x, g: x.g ? [...x.g] : undefined }))])) as PhoneLayout;
const nodes = (L: PhoneLayout, r: Region): LNode[] => (L[r] ??= []);
/** Each button once per orientation (the first place wins), no empty name; empty capsules kept unless `dropEmpty`. */
export function normalize(L: PhoneLayout, known?: (id: string) => boolean, dropEmpty = false): PhoneLayout {
  const out: PhoneLayout = {};
  for (const set of [LAND, PORT]) {
    const seen = new Set<string>();
    for (const r of set) {
      out[r] = (L[r] ?? []).flatMap((x): LNode[] => {
        const ok = (b: unknown): b is string => typeof b === 'string' && !!b && (!known || known(b)) && !seen.has(b) && !!seen.add(b);
        if (Array.isArray(x.g)) { const g = x.g.filter(ok); return dropEmpty && !g.length ? [] : [{ id: typeof x.id === 'string' && x.id ? x.id : newId(), g }]; }
        return ok(x.b) ? [{ id: typeof x.id === 'string' && x.id ? x.id : newId(), b: x.b }] : [];
      });
    }
  }
  return out;
}
/** Where a button is: its region, its node, its place in a capsule (-1 alone). */
export function find(L: PhoneLayout, portrait: boolean, button: string): { r: Region; node: LNode; i: number; at: number } | null {
  for (const r of portrait ? PORT : LAND) { const list = L[r] ?? []; for (let at = 0; at < list.length; at++) { const x = list[at]; if (x.b === button) return { r, node: x, i: -1, at }; const i = x.g?.indexOf(button) ?? -1; if (i >= 0) return { r, node: x, i, at }; } }
  return null;
}
const strip = (L: PhoneLayout, portrait: boolean, button: string): void => {
  for (const r of portrait ? PORT : LAND) L[r] = (L[r] ?? []).flatMap((x) => (x.b === button ? [] : x.g ? [{ ...x, g: x.g.filter((y) => y !== button) }] : [x]));
};
/** A button added to a region (alone at its end, or at the end of capsule `groupId`), taken from its old place first. */
export function addButton(L0: PhoneLayout, r: Region, button: string, groupId?: string): PhoneLayout {
  const L = clone(L0); strip(L, isPortraitRegion(r), button);
  const grp = groupId ? nodes(L, r).find((x) => x.id === groupId && x.g) : undefined;
  if (grp) grp.g!.push(button); else nodes(L, r).push(B(button));
  return L;
}
export function addGroup(L0: PhoneLayout, r: Region): [PhoneLayout, string] { const L = clone(L0); const g = G([]); nodes(L, r).push(g); return [L, g.id]; }
export function removeButton(L0: PhoneLayout, portrait: boolean, button: string): PhoneLayout { const L = clone(L0); strip(L, portrait, button); return L; }
export function removeNode(L0: PhoneLayout, r: Region, id: string): PhoneLayout { const L = clone(L0); L[r] = nodes(L, r).filter((x) => x.id !== id); return L; }
/** A capsule or a lone button moved one place among its region's nodes. */
export function moveNode(L0: PhoneLayout, r: Region, id: string, d: -1 | 1): PhoneLayout {
  const L = clone(L0); const list = nodes(L, r); const i = list.findIndex((x) => x.id === id); const j = i + d;
  if (i < 0 || j < 0 || j >= list.length) return L0; [list[i], list[j]] = [list[j], list[i]]; return L;
}
/** REX's moveButtonInEditor: a step left or right that crosses capsule edges — inside a capsule it moves within it, or
 *  steps out alone past its edge (the capsule kept, even empty); alone, it swaps with a lone neighbour or joins the
 *  neighbouring capsule at its near end. Returns the layout and the node now holding the button. */
export function moveButton(L0: PhoneLayout, portrait: boolean, button: string, d: -1 | 1): [PhoneLayout, string | null] {
  const L = clone(L0); const f = find(L, portrait, button); if (!f) return [L0, null];
  const list = nodes(L, f.r);
  if (f.i < 0) {
    const nb = list[f.at + d]; if (!nb) return [L0, f.node.id];
    if (nb.g) { nb.g = d < 0 ? [...nb.g, button] : [button, ...nb.g]; list.splice(f.at, 1); return [L, nb.id]; }
    [list[f.at], list[f.at + d]] = [nb, f.node]; return [L, f.node.id];
  }
  const g = f.node.g!; const j = f.i + d;
  if (j >= 0 && j < g.length) { [g[f.i], g[j]] = [g[j], g[f.i]]; return [L, f.node.id]; }
  g.splice(f.i, 1); const alone = B(button); list.splice(d < 0 ? f.at : f.at + 1, 0, alone); return [L, alone.id];
}
/** A button taken out of its capsule, alone right after it (REX's ungroupButton). */
export function ungroup(L0: PhoneLayout, portrait: boolean, button: string): [PhoneLayout, string | null] {
  const L = clone(L0); const f = find(L, portrait, button); if (!f || f.i < 0) return [L0, f?.node.id ?? null];
  f.node.g!.splice(f.i, 1); const alone = B(button); nodes(L, f.r).splice(f.at + 1, 0, alone);
  if (!f.node.g!.length) L[f.r] = nodes(L, f.r).filter((x) => x !== f.node);
  return [L, alone.id];
}
/** A lone button made a capsule of its own, in its place. */
export function groupAlone(L0: PhoneLayout, portrait: boolean, button: string): [PhoneLayout, string | null] {
  const L = clone(L0); const f = find(L, portrait, button); if (!f || f.i >= 0) return [L0, f?.node.id ?? null];
  const g = G([button]); nodes(L, f.r)[f.at] = g; return [L, g.id];
}
/** A capsule's buttons each left alone, in its place (REX's dissolveGroup). */
export function dissolve(L0: PhoneLayout, r: Region, id: string): PhoneLayout {
  const L = clone(L0); L[r] = nodes(L, r).flatMap((x) => (x.id === id && x.g ? x.g.map(B) : [x])); return L;
}
/** A button put at the end of capsule `groupId` of its region (REX's moveButtonIntoGroup). */
export function moveIntoGroup(L0: PhoneLayout, portrait: boolean, button: string, groupId: string): PhoneLayout {
  const f = find(L0, portrait, button); if (!f) return L0; if (f.node.id === groupId) return L0;
  const L = clone(L0); strip(L, portrait, button); const g = nodes(L, f.r).find((x) => x.id === groupId && x.g); if (!g) return L0; g.g!.push(button); return L;
}
/** A node (a capsule whole, or a lone button) moved to the end of another region of the same orientation. */
export function moveToRegion(L0: PhoneLayout, from: Region, id: string, to: Region): PhoneLayout {
  if (from === to || isPortraitRegion(from) !== isPortraitRegion(to)) return L0;
  const L = clone(L0); const x = nodes(L, from).find((y) => y.id === id); if (!x) return L0;
  L[from] = nodes(L, from).filter((y) => y !== x); nodes(L, to).push(x); return L;
}
/** The buttons not placed in this orientation, in `all`'s order. */
export const unused = (L: PhoneLayout, portrait: boolean, all: string[]): string[] => { const p = new Set(placedIn(L, portrait)); return all.filter((x) => !p.has(x)); };

// ---- the capsules' look (REX's ControlStyle, in this app's sizes: a 48 px capsule is a full pill at 24 px)
export interface CtlStyle { r: number; bg: boolean; bgO: number; bd: boolean; bdO: number }
export const MAX_RADIUS = 24;
export const DEFAULT_STYLE: CtlStyle = { r: MAX_RADIUS, bg: true, bgO: 0.55, bd: true, bdO: 0.4 };
const clamp = (v: unknown, lo: number, hi: number, d: number): number => (typeof v === 'number' && isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
export const cleanStyle = (s: Partial<CtlStyle> | undefined | null): CtlStyle => ({ r: clamp(s?.r, 0, MAX_RADIUS, DEFAULT_STYLE.r), bg: s?.bg !== false, bgO: clamp(s?.bgO, 0, 1, DEFAULT_STYLE.bgO), bd: s?.bd !== false, bdO: clamp(s?.bdO, 0, 1, DEFAULT_STYLE.bdO) });
/** The style as CSS variables on the player (styles: .kt-cap and the lone buttons read them). The border's alpha at
 *  0.4 is the capsule's old hairline (white at 9 %). */
export const styleVars = (s: CtlStyle): Record<string, string> => ({
  '--kt-cap-r': `${s.r}px`, '--kt-cap-bg': s.bg ? `rgb(24 26 31 / ${+s.bgO.toFixed(3)})` : 'transparent',
  '--kt-cap-bd': s.bd ? `rgb(255 255 255 / ${+(s.bdO * 0.225).toFixed(3)})` : 'transparent', '--kt-cap-blur': s.bg && s.bgO > 0 ? 'blur(12px)' : 'none',
});

// ---- copy and paste as text (REX's PlayerLayoutShare: a share envelope, forgiving when read)
export const SHARE_TAG = 'kurokawa-layout'; const SHARE_V = 1;
export function encodeShare(L: PhoneLayout, style?: CtlStyle): string { return JSON.stringify({ format: SHARE_TAG, version: SHARE_V, layout: normalize(L, undefined, true), knows: LATE_IDS, ...(style ? { style } : {}) }); }
export type ShareResult = { ok: true; layout: PhoneLayout; style?: CtlStyle } | { ok: false; why: 'empty' | 'invalid' };
export function decodeShare(raw: string, known: (id: string) => boolean): ShareResult {
  const text = raw.trim(); if (!text) return { ok: false, why: 'empty' };
  try {
    const o = JSON.parse(text) as { format?: unknown; version?: unknown; layout?: unknown; style?: unknown; knows?: unknown };
    if (!o || o.format !== SHARE_TAG || typeof o.layout !== 'object' || !o.layout || (typeof o.version === 'number' && o.version > SHARE_V)) return { ok: false, why: 'invalid' };
    const raw2 = o.layout as Record<string, unknown>; const L: PhoneLayout = {};
    for (const r of [...LAND, ...PORT]) if (Array.isArray(raw2[r])) L[r] = (raw2[r] as unknown[]).filter((x): x is LNode => !!x && typeof x === 'object') as LNode[];
    // (A text from before a late button: that button put in, as for a saved layout of then.)
    const knows = Array.isArray(o.knows) ? o.knows.filter((x): x is string => typeof x === 'string') : [];
    return { ok: true, layout: withLate(normalize(L, known, true), knows), ...(o.style && typeof o.style === 'object' ? { style: cleanStyle(o.style as Partial<CtlStyle>) } : {}) };
  } catch { return { ok: false, why: 'invalid' }; }
}
/** A pasted layout applied sideways, upright or both: the other orientation's tree kept from `cur`. */
export function applyShare(cur: PhoneLayout, got: PhoneLayout, as: 'land' | 'port' | 'both'): PhoneLayout {
  const out = { ...cur }; for (const r of [...(as !== 'port' ? LAND : []), ...(as !== 'land' ? PORT : [])]) out[r] = (got[r] ?? []).map((x) => ({ ...x, id: newId() }));
  return out;
}

// ---- the bar's small rules (REX's PlayerControlsShared)
/** The speed button's tap: the next speed of the cycle (sorted); from a speed outside it, the next above, else the first. */
export function nextCycleSpeed(cycle: number[], now: number): number {
  const c = [...new Set(cycle.filter((x) => x > 0))].sort((a, b) => a - b); if (!c.length) return 1;
  const i = c.findIndex((x) => Math.abs(x - now) < 0.01);
  return i >= 0 ? c[(i + 1) % c.length] : c.find((x) => x > now + 0.01) ?? c[0];
}
/** The decoder in use, as the bar's chip says it: HW (with copying), HW+ (direct), SW; '' unknown. */
export function decoderTag(hwdecCurrent: string | null | undefined): '' | 'HW' | 'HW+' | 'SW' {
  if (hwdecCurrent === null || hwdecCurrent === undefined) return '';
  const v = String(hwdecCurrent).trim(); if (!v || v === 'no') return 'SW';
  return /-copy$/.test(v) ? 'HW' : 'HW+';
}
/** The next stop after `now` (a chapter's start, else a bookmark's), or null. */
export function nextStop(now: number, chapters: { start: number }[], marks: { t: number }[]): number | null {
  const c = chapters.map((x) => x.start).filter((x) => x > now + 0.5).sort((a, b) => a - b)[0];
  if (c !== undefined) return c;
  const m = marks.map((x) => x.t).filter((x) => x > now + 0.5).sort((a, b) => a - b)[0];
  return m ?? null;
}
