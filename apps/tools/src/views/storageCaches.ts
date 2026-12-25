// Settings → Storage, on every platform: what the app keeps on this device (the browser's estimate of its data), each
// cache with its size and «Clear» (a second tap confirms), «Clear all caches», the largest saved entries, and on a
// computer the app's own temporary files. Nothing here is the user's own data: every cache is fetched or made again
// when needed. Loaded with the Settings page only.
import { h, icon, toast } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import { engineRoom } from '../manga/room';
import { libraryText, roomPick, roomText } from './mangaRoom';

type Size = { bytes: number; n: number };
/** `text`: how its size is said, where not as the others'; `tool`: what else stands in its row (`again`: measured anew). */
interface Cache { id: string; label: () => string; glyph: string; size(): Promise<Size>; clear(): Promise<void>; text?(s: Size): string; tool?(again: () => void): HTMLElement }

const lsKeys = (only: (k: string) => boolean): string[] => { const out: string[] = []; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && only(k)) out.push(k); } } catch { /* none */ } return out; };
const lsSize = (keys: string[]): Size => { let bytes = 0; for (const k of keys) { try { bytes += ((localStorage.getItem(k) ?? '').length + k.length) * 2; } catch { /* none */ } } return { bytes, n: keys.length }; };
const lsDrop = (keys: string[]): void => { for (const k of keys) try { localStorage.removeItem(k); } catch { /* none */ } };
const add = (a: Size, b: Size): Size => ({ bytes: a.bytes + b.bytes, n: a.n + b.n });
const meta = () => import('../storage/metaTrim');

const LIST_KEYS = (k: string) => k.startsWith('kt.cache.anime') && k !== 'kt.cache.animeCovers';
const ART_KEYS = new Set(['kt.anime.art', 'kt.anime.epart', 'kt.anime.fillers', 'kt.tv.art', 'kt.cache.malToAl']);

export const CACHES: Cache[] = [
  { id: 'lists', label: () => t('stCacheLists'), glyph: 'list',
    size: async () => { const { idbCacheAll } = await import('../anime/idbCache'); const all = await idbCacheAll(); const { sizeOf } = await meta(); let s: Size = { bytes: 0, n: 0 }; for (const e of all?.values() ?? []) s = add(s, { bytes: sizeOf(e.data), n: 1 }); return add(s, { bytes: lsSize(lsKeys(LIST_KEYS)).bytes, n: 0 }); },
    clear: async () => { (await import('../anime/listCache')).forget(); const { idbCacheClear } = await import('../anime/idbCache'); await idbCacheClear(); lsDrop(lsKeys(LIST_KEYS)); } },
  { id: 'art', label: () => t('stCacheArt'), glyph: 'images',
    size: async () => { const m = await meta(); const u = (await m.metaUsage(['alm:', 'tvm:'])); const i = await (await import('../anime/info/store')).usage().catch(() => ({ bytes: 0, n: 0 })); return add(add(lsSize(lsKeys((k) => ART_KEYS.has(k))), add(u['alm:'], u['tvm:'])), i); },
    clear: async () => { lsDrop(lsKeys((k) => ART_KEYS.has(k))); await (await meta()).clearMeta(['alm:', 'tvm:']); await (await import('../anime/info/store')).forgetAll(); } },
  // (All that the manga section and its engine keep to be quicker. The library's own is not in it: a line of its own says so.)
  { id: 'manga', label: () => t('stCacheManga'), glyph: 'book',
    size: async () => ({ bytes: await (await import('../manga/tidy')).mangaRoom(), n: 0 }),
    clear: async () => (await import('../manga/tidy')).clearRoom(), text: (s) => roomText(s.bytes), tool: roomPick },
  { id: 'thumbs', label: () => t('stCacheThumbs'), glyph: 'film',
    size: async () => { const u = await (await meta()).metaUsage(['capture:thumb2:', 'capture:scan:']); return add(u['capture:thumb2:'], u['capture:scan:']); },
    clear: async () => { await (await meta()).clearMeta(['capture:thumb2:', 'capture:scan:'], ['capture:scans']); } },
  { id: 'subtr', label: () => t('stCacheSubtr'), glyph: 'translate',
    size: async () => { const u = (await (await meta()).metaUsage(['subtr:']))['subtr:']; return { bytes: u.bytes, n: Math.max(0, u.n - 1) }; },
    clear: async () => { await (await meta()).clearMeta(['subtr:']); } },
  { id: 'fonts', label: () => t('stCacheFonts'), glyph: 'type',
    size: async () => lsSize(lsKeys((k) => k === 'kt.fontNet.cache')),
    clear: async () => lsDrop(['kt.fontNet.cache']) },
  { id: 'previews', label: () => t('stCachePreviews'), glyph: 'scroll',
    size: async () => { const m = await import('../player/seekSprite').catch(() => null); return { bytes: m?.previewCacheSize() ?? 0, n: 0 }; },
    clear: async () => { await (await import('../player/seekSprite')).clearPreviewCache(); } },
];

/** A button that clears on its second tap: the first arms it (a few seconds), as a confirmation that costs no dialog. */
export function armedButton(label: string, onConfirm: () => Promise<void>, cls = ''): HTMLButtonElement {
  let timer = 0;
  const b = h('button', { type: 'button', class: `btn tonal small st-clear ${cls}`.trim() }, icon('trash'), h('span', null, label)) as HTMLButtonElement;
  const disarm = () => { window.clearTimeout(timer); b.classList.remove('armed'); b.lastElementChild!.textContent = label; b.removeAttribute('aria-live'); };
  b.addEventListener('click', async () => {
    if (!b.classList.contains('armed')) { b.classList.add('armed'); b.setAttribute('aria-live', 'polite'); b.lastElementChild!.textContent = t('stClearConfirm'); timer = window.setTimeout(disarm, 4000); return; }
    disarm(); b.disabled = true;
    try { await onConfirm(); } catch (e) { toast(String((e as Error).message ?? e), 'error'); } finally { b.disabled = false; }
  });
  return b;
}

const sizeText = (s: Size): string => (s.bytes > 0 ? formatBytes(s.bytes) + (s.n > 1 ? ` · \u2068${t('stItems', { n: localDigits(s.n) })}\u2069` : '') : t('stEmpty'));

/** The app data line: the browser's estimate of everything the app keeps (caches, IndexedDB, settings), and what the manga
 *  engine keeps in files of its own, which the browser does not see. */
async function appData(): Promise<HTMLElement | null> {
  try {
    const e = await navigator.storage?.estimate?.(); if (!e || !e.quota) return null;
    const used = (e.usage ?? 0) + engineRoom(); const pct = Math.min(100, (used / e.quota) * 100);
    return h('div', { class: 'st-appdata' }, h('div', { class: 'usage-row' }, h('span', { class: 'grow' }, t('stAppData')), h('b', { dir: 'auto' }, t('stAppDataOf', { used: formatBytes(used), quota: formatBytes(e.quota) }))),
      h('div', { class: 'usage-bar', role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct)), 'aria-label': t('stAppData') }, h('i', { style: { width: `${Math.max(pct, used > 0 ? 1 : 0)}%`, '--c': 'var(--md-primary)' } })));
  } catch { return null; }
}

/** The largest localStorage entries (what fills the few megabytes it has). */
async function keyBreakdown(): Promise<HTMLElement> {
  const { localSizes } = await import('../storage/recovery');
  const all = localSizes(); const top = all.slice(0, 12); const total = all.reduce((a, x) => a + x.size * 2, 0);
  return h('details', { class: 'st-keys' }, h('summary', null, h('span', { class: 'grow' }, t('stKeys')), h('b', null, formatBytes(total))),
    h('p', { class: 'hint' }, t('stKeysHint')),
    ...top.map((x) => h('div', { class: 'usage-row' }, h('code', { class: 'grow', dir: 'ltr' }, x.key), h('b', null, formatBytes(x.size * 2)))));
}

/** The computer's temporary files (the Tauri build: kt_temp_usage / kt_temp_clear). */
type TempApi = { tempUsage?(): Promise<{ bytes: number }>; tempClear?(): Promise<{ freed: number; removed: number; left: number }> };
function tempRow(): HTMLElement | null {
  const api = (window as unknown as { kurokawaTools?: TempApi }).kurokawaTools;
  if (!api?.tempUsage || !api.tempClear) return null;
  const size = h('small', { class: 'src' }, '…');
  const refresh = () => void api.tempUsage!().then((r) => { size.textContent = r.bytes > 0 ? formatBytes(r.bytes) : t('stEmpty'); }).catch(() => { size.textContent = '—'; });
  refresh();
  return h('div', { class: 'st-temp' }, h('h4', null, t('stTemp')), h('p', { class: 'hint' }, t('stTempHint')),
    h('div', { class: 'st-cache-row' }, icon('folder'), h('span', { class: 'grow' }, t('stTempInUse'), size),
      armedButton(t('stClear'), async () => { const r = await api.tempClear!(); toast(r.left > 0 ? t('stTempKept', { size: formatBytes(r.freed) }) : t('stCleared', { size: formatBytes(r.freed) })); refresh(); })));
}

/** The whole section, drawn into the Storage card: its rows at once, each size as soon as it is known. */
export function cacheSection(): HTMLElement {
  const box = h('div', { class: 'st-caches' }), sizes = new Map<string, Size>(), rows = new Map<string, HTMLElement>(), whole = h('div', { class: 'st-appdata' }, h('div', { class: 'usage-row' }, h('span', { class: 'grow' }, t('stAppData')), h('b', null, '…')), h('div', { class: 'usage-bar' })), keys = h('div');
  const total = (): number => [...sizes.values()].reduce((a, s) => a + s.bytes, 0);
  const say = (c: Cache, s: Size | null): void => {
    const row = rows.get(c.id)!; if (s) sizes.set(c.id, s); else sizes.delete(c.id); row.querySelector('small')!.textContent = !s ? '…' : c.text?.(s) ?? sizeText(s); row.querySelector<HTMLButtonElement>('.st-clear')!.disabled = !s?.bytes; all.disabled = !total();
    // (Seek-bar previews only where they are made: shown once something is kept.)
    if (c.id === 'previews') { if (s?.bytes) all.parentElement!.before(row); else row.remove(); }
  };
  const measure = async (c: Cache): Promise<void> => { const was = engineRoom(); say(c, await c.size().catch(() => ({ bytes: 0, n: 0 }))); if (engineRoom() !== was) void about(); };
  const about = async (): Promise<void> => { const [data, large] = await Promise.all([appData(), keyBreakdown()]); if (data) whole.replaceChildren(...data.childNodes); else whole.remove(); const open = !!keys.querySelector('details')?.open; keys.replaceChildren(large); if (open) (large as HTMLDetailsElement).open = true; };
  // (What really went: something may not have answered.)
  const freed = (had: number, left: number): void => toast(t('stCleared', { size: formatBytes(Math.max(0, had - left)) }));
  const all = armedButton(t('stClearAll'), async () => { const had = total(); for (const c of CACHES) { say(c, null); await c.clear().catch(() => undefined); } const { freeStorageSpace } = await import('../storage/recovery'); freeStorageSpace(); await Promise.all([...CACHES.map(measure), about()]); freed(had, total()); all.disabled = !total(); }, 'st-clear-all');
  for (const c of CACHES) {
    const btn = armedButton(t('stClear'), async () => { const had = sizes.get(c.id)?.bytes ?? 0; say(c, null); try { await c.clear(); } finally { await Promise.all([measure(c), about()]); } freed(had, sizes.get(c.id)?.bytes ?? 0); btn.disabled = !sizes.get(c.id)?.bytes; });
    rows.set(c.id, h('div', { class: 'st-cache-row', dataset: { cache: c.id } }, icon(c.glyph), h('span', { class: 'grow' }, c.label(), h('small', { class: 'src' })), c.tool?.(() => { say(c, null); void measure(c); }), btn));
  }
  // (What stays whatever is cleared here: only where there is a library.)
  void import('../manga/tidy').then(async (m) => { if (!m.worksKept()) return; const size = h('small', { class: 'src' }, '…'); rows.get('manga')!.after(h('div', { class: 'st-cache-row st-stays' }, icon('bookmark'), h('span', { class: 'grow' }, t('mgsLibRoom'), size))); const k = await m.mangaSizes(); size.textContent = libraryText(k.library + k.covers); }).catch(() => undefined);
  box.append(...[whole, h('h4', null, t('stCaches')), h('p', { class: 'hint' }, t('stCachesHint')), ...rows.values(), h('div', { class: 'row-actions' }, all), keys, tempRow()].filter((x): x is HTMLElement => !!x));
  for (const c of CACHES) { say(c, null); void measure(c); } void about();
  return box;
}
