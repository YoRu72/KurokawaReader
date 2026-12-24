// GIF — the start: from what one is made (a video, pictures, a GIF to change), the projects begun before, and the
// videos already downloaded.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, formatDateShort } from '../i18n';
import { offerUndo } from '../ui/undo';
import { videoTile } from '../ui/videoStill';
import { seconds } from './parts';
import { dropProject, hideRow, projects, showRow, type Row } from './store';

export interface StartOptions { onPick(kind: 'video' | 'pictures' | 'edit'): void; onVideo(path: string, name: string): void; onProject(r: Row): void }
type Video = { path: string; name: string };
const videos = async (): Promise<Video[]> => (await (await import('../capture/live')).downloadVideos().catch(() => [])).filter((v) => v.whole).map((v) => ({ path: v.path, name: v.name }));
const tileOf = (v: Video): HTMLElement => videoTile(v.path, async () => (await import('../capture/ops')).itemUrl(v.path), 320, 30);

export function startView(o: StartOptions): HTMLElement {
  const way = (kind: 'video' | 'pictures' | 'edit', glyph: string, name: string, line: string) => h('button', { type: 'button', class: 'gif-way', 'data-act': `gif-${kind}`, onclick: () => o.onPick(kind) }, h('span', { class: 'gif-way-i' }, icon(glyph)), h('span', { class: 'gif-way-t' }, h('b', null, name), h('small', null, line)));
  const kept = h('section', { class: 'gif-sec', hidden: true }), films = h('section', { class: 'gif-sec', hidden: true });
  const drawKept = async () => {
    const rows = await projects(); kept.hidden = !rows.length; if (!rows.length) return;
    kept.replaceChildren(h('h2', null, t('gifProjects')), h('div', { class: 'gif-projects' }, ...rows.map((r) => h('div', { class: 'gif-project', 'data-project': r.id }, h('button', { type: 'button', class: 'gif-project-go', onclick: () => o.onProject(r) }, h('span', { class: 'gif-project-pic' }, r.thumb ? h('img', { src: r.thumb, alt: '', loading: 'lazy' }) : icon('gif')), h('b', { dir: 'auto' }, r.name), h('small', null, seconds((Math.round(r.len * 10) / 10).toFixed(1)), ' · ', formatDateShort(r.at))),
      iconButton('trash', `${t('delete')}: ${r.name}`, () => { void hideRow(r.id).then((was) => { void drawKept(); if (was) offerUndo(t('gifProjectGone'), async () => { await showRow(was); await drawKept(); }, undefined, { commit: () => dropProject(r.id) }); }); })))));
  };
  const drawFilms = async () => {
    const vs = await videos(); films.hidden = !vs.length; if (!vs.length) return; const go = (v: Video) => h('button', { type: 'button', class: 'gif-film', onclick: () => o.onVideo(v.path, v.name) }, h('span', { class: 'gif-film-pic' }, icon('film'), tileOf(v)), h('span', { dir: 'auto' }, v.name));
    films.replaceChildren(h('div', { class: 'gif-sec-h' }, h('h2', null, t('capFromDownloads')), vs.length > 6 ? h('button', { type: 'button', class: 'btn tonal small', 'data-act': 'gif-downloads', onclick: () => { const sh = openSheet(t('capFromDownloads'), t('close')); sh.body.append(h('div', { class: 'dest-list' }, ...vs.slice(0, 300).map((v) => h('button', { type: 'button', class: 'dest-row', onclick: () => { sh.close(); o.onVideo(v.path, v.name); } }, icon('film'), h('span', { dir: 'auto' }, v.name))))); } }, t('gifAllVideos')) : null), h('div', { class: 'gif-films' }, ...vs.slice(0, 6).map(go)));
  };
  void drawKept(); void drawFilms();
  return h('div', { class: 'gif-start' }, h('div', { class: 'gif-ways' }, way('video', 'film', t('gifFromVideo'), t('gifFromVideoLine')), way('pictures', 'images', t('gifFromPictures'), t('gifFromPicturesLine')), way('edit', 'gif', t('gifEditOne'), t('gifEditLine'))), kept, films);
}
