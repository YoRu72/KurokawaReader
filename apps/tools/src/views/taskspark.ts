// (PLY2: the downloads list's own part of the task map — its history and little speed line — kept light, so the start
// does not fetch the whole map; taskmap.ts re-exports it.)
import { h } from '../ui/dom';
import { t, formatBytes, localDigits } from '../i18n';
import type { Task } from '../engine/types';
import { plainEngineError, wasRetried } from '../downloads/errors';
export interface TaskHistory { speeds: number[]; ups: number[]; at: number; log: { t: number; text: string }[]; lastState?: string; lastConn?: number; startedAt?: number }
const histories = new Map<string, TaskHistory>();
const CAP = 120;
/** The task's history, one speed sample a second (the last two minutes kept). */
export function historyOf(x: Task): TaskHistory {
  let hst = histories.get(x.id); if (!hst) { hst = { speeds: [], ups: [], at: 0, log: [{ t: x.addedAt, text: t('logAdded') }, ...(wasRetried(x) ? [{ t: x.addedAt, text: t('logDirectRetry') }] : [])] }; histories.set(x.id, hst); }
  const now = Date.now();
  if ((x.state === 'downloading' || x.state === 'seeding' || x.state === 'metadata') && now - hst.at >= 900) {
    hst.at = now; hst.speeds.push(x.downSpeed || 0); hst.ups.push(x.upSpeed || 0);
    if (hst.speeds.length > CAP) { hst.speeds.shift(); hst.ups.shift(); }
    hst.startedAt ??= now;
  }
  if (hst.lastState !== x.state) { if (hst.lastState !== undefined) hst.log.push({ t: now, text: t('logState', { s: x.state === 'done' ? t('stateDone') : x.state === 'failed' ? t('stateFailed') + (x.error ? `: ${plainEngineError(x.error) ? `${plainEngineError(x.error)} (${x.error})` : x.error}` : '') : x.state === 'paused' ? t('statePaused') : x.state === 'downloading' ? t('stateDownloading') : x.state }) }); hst.lastState = x.state; }
  if (x.connections !== undefined && x.connections !== hst.lastConn && x.state === 'downloading') { if (hst.lastConn !== undefined) hst.log.push({ t: now, text: t('logConnections', { n: x.connections }) }); hst.lastConn = x.connections; }
  if (hst.log.length > 60) hst.log.splice(0, hst.log.length - 60);
  return hst;
}
export const average = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0);
export function smoothPath(values: number[], w: number, h: number, max?: number, pad = 2): { line: string; area: string } {
  if (values.length < 2) return { line: '', area: '' };
  const top = (max ?? Math.max(...values, 1)) * 1.1 || 1; const step = w / (values.length - 1);
  const pts = values.map((v, i) => [i * step, h - pad - (Math.max(0, v) / top) * (h - pad * 2)] as const); const f = (n: number) => n.toFixed(1);
  let d = `M${f(pts[0][0])} ${f(pts[0][1])}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
    const c1y = Math.min(h, Math.max(0, p1[1] + (p2[1] - p0[1]) / 6)), c2y = Math.min(h, Math.max(0, p2[1] - (p3[1] - p1[1]) / 6));
    d += `C${f(p1[0] + (p2[0] - p0[0]) / 6)} ${f(c1y)} ${f(p2[0] - (p3[0] - p1[0]) / 6)} ${f(c2y)} ${f(p2[0])} ${f(p2[1])}`;
  }
  return { line: d, area: `${d}L${f(w)} ${h}L0 ${h}Z` };
}
/** A round top for the scale (256 KB/s, 1, 2, 4, 5, 10 … MB/s). */
export function niceMax(v: number): number {
  const mb = 1048576; const steps = [256 * 1024, 512 * 1024, mb, 2 * mb, 4 * mb, 5 * mb, 10 * mb, 20 * mb, 25 * mb, 40 * mb, 50 * mb, 80 * mb, 100 * mb, 200 * mb, 400 * mb, 1000 * mb];
  return steps.find((s) => s >= v * 1.05) ?? v * 1.2;
}
let gid = 0; export const nextGid = (): number => ++gid;
export const svgEl = (markup: string, cls: string) => { const w = h('div', { class: cls }); w.innerHTML = markup; return w; };

export function fmtSecs(s: number): string { s = Math.max(0, Math.round(s)); const hh = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60; return localDigits(hh ? `${hh}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`); }
export function sparkline(hst: TaskHistory): HTMLElement | null {
  if (hst.speeds.length < 3) return null; const W = 120, H = 22; const id = `kt-sp${++gid}`;
  const { line, area } = smoothPath(hst.speeds.slice(-60), W, H, undefined, 2);
  return svgEl(`<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="currentColor" stop-opacity=".32"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs><path d="${area}" fill="url(#${id})"/><path d="${line}" fill="none" stroke="currentColor" stroke-width="1.4" vector-effect="non-scaling-stroke"/></svg>`, 'kt-spark');
}
