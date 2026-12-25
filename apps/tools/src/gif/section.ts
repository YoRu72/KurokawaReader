// GIF — the add-on's section (#/gif): the start (start.ts) and the editor of the project at hand (editor.ts). The
// project stays while the section is left and come back to, and is kept among the projects when it is closed.
import css from '../styles/gif.css' with { type: 'text' };
import { h, icon, iconButton, toast } from '../ui/dom';
import { t } from '../i18n';
import { installed } from '../addons';
import { captureIO } from '../capture/io';
import { onBack } from '../ui/backstack';
import { getSettings } from '../settings';
import type { Line } from './cues';
import { gifEditor, settled, type GifEditor } from './editor';
import { onGifAsk, takeGifAsk } from './open';
import { eachOf, newProject, rateFor, withRange, type GifProject } from './project';
import { MOVING_FILE, openSource, picturesSource, SourceError, STILL_FILE, VIDEO_FILE, type Opened } from './source';
import { startView } from './start';
import { dropProject, readProject, sweepGone, type Row } from './store';

/** The project at hand, the file it was opened from and what that left on the disk. */
let kept: { p: GifProject; from: string; open: Opened; cues?: Line[] } | null = null;
/** (A GIF still being made from it reads what it left on the disk: that goes once it is done.) */
const letGo = (): void => { const k = kept; kept = null; if (k) void settled().then(() => k.open.drop()); };
const nameOf = (f: string): string => { const n = f.split(/[\\/]/).pop() ?? f; try { return decodeURIComponent(n); } catch { return n; } };

export function gifView(): HTMLElement & { dispose?: () => void } {
  if (!document.getElementById('gif-css')) document.head.append(h('style', { id: 'gif-css' }, css as string));
  const io = captureIO(); const phone = io.kind !== 'pc'; let ed: GifEditor | null = null; let alive = true; let turn = 0;
  const title = h('div', { class: 'title' }); const body = h('div', { class: 'gif-body' }); const lead = h('div', { class: 'topbar-actions gif-lead' }); const acts = h('div', { class: 'topbar-actions gif-acts' });
  const root = h('div', { class: 'view gif-section' }, h('header', { class: 'topbar' }, lead, title, acts), body) as HTMLElement & { dispose?: () => void };
  // (The messages stand higher over the editor's own bar: only while this page is the one in front.)
  const front = (): void => { document.body.classList.toggle('gif-editing', root.isConnected && root.classList.contains('editing')); }; window.addEventListener('hashchange', front); window.addEventListener('kt:returned', front);
  const head = (name: string | null) => { root.classList.toggle('editing', !!name); front(); title.replaceChildren(h('span', null, h('bdi', null, name ?? t('navGif')))); lead.replaceChildren(...(name ? [iconButton('close', t('close'), () => { shut(); start(); })] : [])); lead.hidden = !name; acts.replaceChildren(...(name && ed ? ed.actions : [])); };
  const shut = () => { ed?.dispose(); ed = null; letGo(); };
  const say = (glyph: string, name: string, line: string, ...kids: (HTMLElement | null)[]) => { shut(); head(null); body.replaceChildren(h('div', { class: 'empty gif-empty' }, h('div', { class: 'glyph' }, icon(glyph)), h('h2', null, name), h('p', { dir: 'auto' }, line), h('div', { class: 'actions' }, ...kids))); };
  const btn = (act: string, ic: string, label: string, main: boolean, fn: () => void) => h('button', { type: 'button', class: `btn ${main ? 'primary' : 'tonal'}`, 'data-act': act, onclick: fn }, icon(ic), h('span', null, label));

  function start(): void {
    turn++; if (!installed('gif')) { say('gif', t('navGif'), t('gifNotAdded'), btn('gif-add', 'plus', t('gifAdd'), true, () => { void import('../addons/need').then((m) => m.needAddon('gif', t('gifNotAdded'))).then((ok) => { if (ok && alive) start(); }); })); return; }
    if (io.kind === 'web') { say('gif', t('gifStartTitle'), t('framesGifWeb')); return; }
    head(null); body.replaceChildren(startView({ onPick: (k) => void pick(k), onVideo: (path, name) => void open({ files: [path], name }), onProject: (r) => void reopen(r) })); body.scrollTop = 0;
  }
  async function pick(kind: 'video' | 'pictures' | 'edit' | 'any', then: (files: string[]) => void = (files) => void open({ files, name: nameOf(files[0]) })): Promise<void> {
    const { pickFiles } = await import('../archives'); const fs = await pickFiles(kind === 'pictures').catch(() => [] as string[]); if (!fs.length || !alive) return; const names = fs.map(nameOf);
    // (Whatever was chosen is taken for what it is, whichever button was pressed.)
    const stills = fs.filter((_, i) => STILL_FILE.test(names[i])); if (kind === 'pictures' && fs.length > 1) { if (stills.length < 2) { toast(t('gifNotPictures'), 'error', 4000); return; } then(stills.sort((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }))); return; }
    if (!VIDEO_FILE.test(names[0]) && !MOVING_FILE.test(names[0])) { toast(t(kind === 'video' ? 'gifNotVideo' : kind === 'pictures' || stills.length ? 'gifTwoPictures' : 'gifNotMoving'), 'error', 4000); return; } then([fs[0]]);
  }
  /** The wait while a file is opened, which can be ended. */
  const waiting = (name: string): number => { const my = ++turn; shut(); head(null); body.replaceChildren(h('div', { class: 'empty gif-empty', role: 'status' }, h('div', { class: 'spinner', 'aria-hidden': 'true' }), h('p', { dir: 'auto' }, name), h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn', onclick: () => start() }, t('cancel'))))); return my; };
  const reading = async (files: string[], name: string): Promise<Opened> => (files.length > 1 ? picturesSource(files, eachOf(files.length, phone), io) : openSource(files[0], name, io));
  const engine = async (): Promise<boolean> => (await import('../packs')).ensurePacks(['ffmpeg'], t('gifNeedsFfmpeg'));
  async function open(a: { files: string[]; name: string; a?: number; b?: number; cues?: Line[] }): Promise<void> {
    const my = waiting(a.name);
    try {
      if (!(await engine())) { if (alive && my === turn) start(); return; }
      const got = await reading(a.files, a.name); if (!alive || my !== turn) { void got.drop(); return; } got.src.name = a.name;
      let p = newProject(`g${Date.now().toString(36)}`, got.src, getSettings().capture?.gifLook as undefined, phone, a.a ?? 0); if (got.src.kind === 'frames' && !got.src.apart) p.look = { ...p.look, fps: rateFor(got.src.ms![0], p.look.fps) }; if (a.a !== undefined && a.b !== undefined) p = withRange(p, a.a, a.b, phone); kept = { p, from: a.files.length > 1 ? '' : a.files[0], open: got, cues: a.cues }; edit(true);
    } catch (e) {
      if (!alive || my !== turn) return; const why = e instanceof SourceError ? e.why : 'unreadable';
      say('alert', t(why === 'still' ? 'gifStill' : 'gifUnreadable'), a.name, why === 'still' ? null : btn('gif-again', 'refresh', t('retry'), true, () => void open(a)), btn('gif-other', 'folder', t('gifOther'), why === 'still', () => void pick('any')), btn('gif-back', 'back', t('back'), false, () => start()));
    }
  }
  const dropBtn = (r: Row) => btn('gif-drop-project', 'trash', t('gifDropProject'), false, () => { void dropProject(r.id).then(() => { if (alive) start(); }); });
  /** A project opened again; its file moved or gone is said, and can be shown again. */
  async function reopen(r: Row, files?: string[]): Promise<void> {
    const my = waiting(r.name); let p: GifProject | null = null;
    try {
      if (!(await engine())) { if (alive && my === turn) start(); return; } p = await readProject(r.id, phone); if (!alive || my !== turn) return;
      if (!p) { say('alert', t('gifProjectBad'), r.name, btn('gif-again', 'refresh', t('retry'), true, () => void reopen(r, files)), dropBtn(r), btn('gif-back', 'back', t('back'), false, () => start())); return; }
      const own = p.src.kind === 'frames' && !r.from; const at = files ?? (own ? p.src.files! : [r.from || p.src.path!]); const got = at.length > 1 ? await picturesSource(at, p.src.ms?.[0] ?? eachOf(at.length, phone), io, p.src.name) : await openSource(at[0], nameOf(at[0]), io); if (!alive || my !== turn) { void got.drop(); return; }
      got.src.name = p.src.name; if (own && !files) got.src = { ...p.src }; kept = { p: withRange({ ...p, src: got.src }, p.a, p.b, phone), from: at.length > 1 ? '' : at[0], open: got }; edit();
    } catch {
      if (!alive || my !== turn) return; say('alert', t('gifFileGone'), r.name, btn('gif-find-file', 'folder', t('gifFindFile'), true, () => void pick(p?.src.kind === 'frames' && !r.from ? 'pictures' : 'any', (fs) => void reopen(r, fs))), dropBtn(r), btn('gif-back', 'back', t('back'), false, () => start()));
    }
  }
  function edit(fresh = false): void { const k = kept!; ed = gifEditor(k.p, { fresh, onProject: (p) => { k.p = p; }, from: k.from, cues: k.cues }); head(k.p.src.name); body.replaceChildren(ed.el); if (!root.isConnected) ed.rest(); }
  /** What another part of the app asked to open. */
  const asked = (): boolean => { if (!installed('gif') || io.kind === 'web') return false; const a = takeGifAsk(); if (!a) return false; void open(a); return true; };
  // (A computer: a file dropped anywhere on the section.)
  if (!phone) {
    const files = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes('Files'); let depth = 0; const veil = (on: boolean) => { if (!on) depth = 0; root.classList.toggle('gif-drop', on); };
    root.addEventListener('dragenter', (e) => { if (!files(e) || !installed('gif')) return; e.preventDefault(); e.stopPropagation(); depth++; veil(true); }); root.addEventListener('dragover', (e) => { if (files(e)) { e.preventDefault(); if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy'; } }); root.addEventListener('dragleave', () => { if (--depth <= 0) veil(false); });
    root.addEventListener('drop', (e) => { if (!files(e) || !installed('gif')) return; e.preventDefault(); e.stopPropagation(); veil(false); const all = Array.from(e.dataTransfer?.files ?? []); const good = all.filter((f) => VIDEO_FILE.test(f.name) || STILL_FILE.test(f.name) || MOVING_FILE.test(f.name)); if (!good.length) { toast(t('gifNotMoving'), 'error', 4000); return; }
      void (async () => { const { pathOfDropped } = await import('../capture/dropped'); const stills = good.length > 1 ? good.filter((f) => STILL_FILE.test(f.name)) : []; const want = stills.length > 1 ? stills : [good[0]]; const at = (await Promise.all(want.map(pathOfDropped))).filter((x): x is string => !!x); if (!at.length || (want.length > 1 && at.length < 2)) { toast(t('capDropLost', { name: want[0].name }), 'error', 7000, { label: t('gifOther'), run: () => void pick('any') }); return; } void open({ files: at, name: want[0].name }); })(); });
  }
  void sweepGone().catch(() => undefined);
  if (!asked()) { if (kept && installed('gif')) edit(); else { letGo(); start(); } }
  // (The app keeps a section's screen while another is in front: the editor rests then. Removed from Add-ons meanwhile: the start again.)
  const seen = new MutationObserver(() => { if (!root.isConnected) ed?.rest(); else if (asked()) return; else if (ed && !installed('gif')) { shut(); start(); } else ed?.wake(); }); const app = document.getElementById('app'); if (app) seen.observe(app, { childList: true });
  // (Back, on a phone: from the editor, a wait or a message to the start; the project is kept.)
  const unBack = onBack(() => { if (!root.isConnected || body.querySelector('.gif-start') || !installed('gif') || io.kind === 'web') return false; shut(); start(); return true; }, 'subpage', 'gif editor');
  const off = onGifAsk(() => { if (root.isConnected) asked(); });
  root.dispose = () => { alive = false; window.removeEventListener('hashchange', front); window.removeEventListener('kt:returned', front); root.classList.remove('editing'); front(); off(); unBack(); seen.disconnect(); ed?.dispose(); ed = null; };
  return root;
}
