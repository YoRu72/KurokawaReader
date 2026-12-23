// Doubles: files with the same bytes in them, wherever they are. Looked for only when asked — it reads the files —, with
// what is being read and a Stop; then each lot under its own line, the copies to keep in one tap: one lot at a time, or
// every lot at once (kept: the oldest, then the one with the shortest path — the copy is usually the newer and deeper).
// A phone compares them itself; on a computer the file index says which files are of one size, and those are read here.
import { h } from '../ui/dom';
import { t, formatBytes, countFiles, localDigits } from '../i18n';
import type { Entry } from './files';
import { joinMeta, placeName } from './filesNames';
import { act, sayBox, storages, summary, whereIs, nDigits, type Page, type PageHost } from './filesPages';

interface Lot { size: number; files: Entry[] }
const found = new Map<string, Lot[]>();
/** The one to keep first. */
export const keepFirst = (files: Entry[]): Entry[] => files.slice().sort((a, b) => (a.mtime || Infinity) - (b.mtime || Infinity) || a.path.length - b.path.length || (a.path < b.path ? -1 : 1));

export function twinsPage(scope: string, host: PageHost): Page {
  let dead = false; let turn = 0; let state: 'idle' | 'busy' | 'done' | 'stopped' | 'failed' = 'idle'; let why = ''; let lots: Lot[] = []; let halt: (() => void) | null = null; const lotOf = new Map<string, Lot>();
  const path = scope || storages(host.roots())[0]?.path || ''; const top = h('div', { class: 'fx-twins-top' }); const el = h('div', { class: 'fx-twins' }, top);
  const flat = (): Entry[] => lots.flatMap((l) => l.files); const extra = () => lots.reduce((a, l) => a + l.size * (l.files.length - 1), 0);
  const settle = (l: Lot[]) => { lots = l.filter((x) => x.files.length > 1).map((x) => ({ size: x.size, files: keepFirst(x.files) })).sort((a, b) => b.size * (b.files.length - 1) - a.size * (a.files.length - 1)); lotOf.clear(); for (const x of lots) for (const f of x.files) lotOf.set(f.path, x); };
  const bar = h('i'); const told = h('span', { class: 'fx-busy-name', dir: 'auto' });
  const drawTop = () => {
    if (state === 'busy') { top.replaceChildren(h('div', { class: 'fx-work', role: 'status' }, h('div', { class: 'files-job-bar' }, bar), h('div', { class: 'fx-work-line' }, told, h('button', { type: 'button', class: 'btn tonal small', onclick: () => halt?.() }, t('fpStop'))))); return; }
    if (!lots.length) { top.replaceChildren(); return; }
    top.replaceChildren(h('div', { class: 'fx-figure' }, h('b', null, formatBytes(extra())), h('span', null, t('fpCanFree')), h('span', { class: 'fx-free' }, t('fpLots', { n: nDigits(lots.length) }))), ...(state === 'stopped' ? [h('p', { class: 'fx-line' }, t('fpStopped'))] : []),
      h('div', { class: 'fx-acts' }, act('check', t('fpPickExtra'), () => host.select(lots.flatMap((l) => l.files.slice(1).map((f) => f.path))), 'primary'), act('refresh', t('fpLookAgain'), () => void look(), 'text')));
  };
  const show = (fresh: boolean) => { drawTop(); host.rows(flat(), fresh); };
  const progress = (n: number, of: number, name: string) => { bar.style.width = `${of ? Math.round((n / of) * 100) : 0}%`; told.textContent = joinMeta([of ? `${localDigits(n)} / ${localDigits(of)}` : t('fpLooking'), name]); };
  const look = async (): Promise<void> => {
    const my = ++turn; const old = () => dead || my !== turn; let cut = false; state = 'busy'; why = ''; settle([]); progress(0, 0, ''); show(true); const pl = host.plug(); let off: { remove(): void } | null = null;
    try {
      if (pl) {
        halt = () => { cut = true; void pl.filesAnalyzeStop(); }; off = await pl.addListener('files', (d) => { if (d.id === 'analyze' && d.status === 'progress' && !old()) progress(d.files ?? 0, d.ofFiles ?? 0, d.name ?? ''); });
        const r = await pl.filesDuplicates({ path }); if (old()) return; settle(r.duplicates ?? []);
      } else {
        halt = () => { cut = true; }; const sum = await summary(path, { same: 400 }); if (old()) return; if (!sum) throw new Error(t('fpNotCounted'));
        const lotsBySize = sum.same ?? []; const all = lotsBySize.reduce((a, x) => a + x.files.length, 0); let n = 0; const out: Lot[] = [];
        for (const x of lotsBySize) { const by = new Map<string, Entry[]>(); for (const f of x.files) { if (cut || old()) break; progress(++n, all, f.name); try { const sig = await host.hash!(f.path); by.set(sig, [...(by.get(sig) ?? []), f]); } catch { /* not readable: no double of anything */ } } if (cut || old()) break; for (const files of by.values()) if (files.length > 1) out.push({ size: x.size, files }); }
        if (old()) return; settle(out);
      }
      state = cut ? 'stopped' : 'done'; if (!cut) { found.set(path, lots); while (found.size > 4) found.delete(found.keys().next().value as string); }
    } catch (e) { if (old()) return; if (cut) state = 'stopped'; else { state = 'failed'; why = String((e as Error)?.message ?? e); } }
    finally { off?.remove(); halt = null; }
    show(true);
  };
  const load = async (): Promise<Entry[]> => {
    // (Read again after a delete, or on coming back: what is gone, or no longer the file that was compared, is let go — every
    // one of them looked at: «Choose the extra ones» reaches far past what is on the screen.)
    if (state === 'idle' && found.has(path)) { settle(found.get(path)!); state = 'done'; }
    if (state !== 'busy' && lots.length) { const my = turn; const l = flat(); const there = new Set<string>(); for (let i = 0; i < l.length; i += 24) await Promise.all(l.slice(i, i + 24).map(async (f) => { const r = await host.stat(f.path); if (!r || (r.exists !== false && (r.size ?? f.size) === f.size && (!(r.mtime! > 0) || !(f.mtime > 0) || Math.abs(r.mtime! - f.mtime) <= 2000))) there.add(f.path); })); if (dead || my !== turn) return flat(); settle(lots.map((x) => ({ ...x, files: x.files.filter((f) => there.has(f.path)) }))); found.set(path, lots); }
    drawTop(); return flat();
  };
  return {
    el, list: true, load,
    meta: (e) => whereIs(e.path, host.roots()), end: (e) => formatBytes(e.size),
    section: (e, before) => { const lot = lotOf.get(e.path); if (!lot || (before && lotOf.get(before.path) === lot)) return null; return h('div', { class: 'fx-lot' }, h('b', null, `${localDigits(lot.files.length)} × ${formatBytes(lot.size)}`), h('span', { class: 'grow' }), h('button', { type: 'button', class: 'btn text small', onclick: () => { const cur = host.picked(); const others = [...cur].filter((p) => lotOf.get(p) !== lot); host.select([...others, ...lot.files.slice(1).map((f) => f.path)]); } }, t('fpKeepOne'))); },
    empty: () => (state === 'busy' ? h('div', { class: 'fx-say' }, h('div', { class: 'spinner small' }), h('b', null, t('fpComparing')), h('p', null, t('fpComparingSub'))) : state === 'failed' ? sayBox('alert', t('fpNotCompared'), why, act('refresh', t('tryAgain'), () => void look()))
      : state === 'idle' || state === 'stopped' ? sayBox('copy', state === 'stopped' ? t('fpStopped') : t('fpDupsTitle', { name: `\u2068${host.roots().find((r) => r.path === path)?.name ?? placeName(path)}\u2069` }), t('fpComparingSub'), act('search', t('fpDupsStart'), () => void look(), 'primary')) : sayBox('check', t('fpNoDups'), '', act('refresh', t('fpLookAgain'), () => void look()))),
    warn: (ps) => { const gone = new Set(ps); const n = lots.filter((l) => l.files.every((f) => gone.has(f.path))).length; return n ? t('fpNoneLeft', { n: countFiles(n) }) : ''; },
    dispose: () => { dead = true; turn++; halt?.(); },
  };
}
