// «Name & folder» in the video sheet: ready names, one tapped together from pieces, the folder's rule — and the very name
// the file will get, filled in as yt-dlp does (downloads/videoNamePreview.ts), before anything is fetched.
import { h, icon } from '../ui/dom';
import { t } from '../i18n';
import { safeTemplate, type FolderRule, type NameStyle } from '../downloads/videoArgs';
import { nameOf, PIECES, patternOf, piecesIn, type NameFacts, type PieceKey } from '../downloads/videoNamePreview';
import { soundOf } from '../video/bigPicks';
import { block, chip, chips, note, sw, videoOf, type VideoState } from './videoBits';

/** What the page said, as yt-dlp will fill it in: the video's, or the list's first ticked one. */
export function factsOf(s: VideoState): NameFacts {
  const v = videoOf(s); if (v) return { id: v.id, title: v.title, uploader: v.uploader, channel: v.channel, upload_date: v.date, height: s.o.mode === 'audio' ? undefined : s.pick?.picked.height || undefined, extractor_key: v.site, duration: v.duration };
  const l = s.list; const r = l?.first(); return { id: r?.id, title: r?.title ?? r?.url, uploader: l?.channel(), channel: l?.channel(), upload_date: r?.date, extractor_key: r?.site, playlist_title: l?.name(), playlist_index: r?.no, height: s.o.mode === 'audio' ? undefined : s.o.height || 1080 };
}
export function endingOf(s: VideoState): string {
  const o = s.o; if (o.mode === 'video') return o.container; if (o.audio !== 'original') return o.audio; const c = soundOf(s.pick?.picked.audio); return c === 'AAC' ? 'm4a' : c === 'Opus' ? 'opus' : c === 'MP3' ? 'mp3' : c === 'Vorbis' ? 'ogg' : 'm4a';
}
/** «Folder / Name.mp4», from the arguments that will be run. */
export const previewOf = (s: VideoState, args: string[]): string => nameOf(args, { ...factsOf(s), ext: endingOf(s) });
export function previewEl(path: string): HTMLElement {
  const bits = path.split('/'); const file = bits.pop() ?? '';
  return h('p', { class: 'vp-preview', 'data-preview': '', title: path }, ...bits.map((b) => h('span', { class: 'vp-dir' }, icon('folder'), h('bdi', null, b))), h('bdi', { class: 'vp-file', dir: 'auto' }, file));
}
const PIECE: Record<PieceKey, 'vpPcTitle' | 'vpPcChannel' | 'vpPcDate' | 'vpPcNumber' | 'vpPcList' | 'vpPcSite' | 'vpPcQuality' | 'vpPcId'> = { title: 'vpPcTitle', channel: 'vpPcChannel', date: 'vpPcDate', number: 'vpPcNumber', list: 'vpPcList', site: 'vpPcSite', quality: 'vpPcQuality', id: 'vpPcId' };

export function nameBody(s: VideoState, preview: HTMLElement): (Node | null)[] {
  const o = s.o; const list = !!s.list; const put = () => { s.change(); s.redraw(); };
  const names: [NameStyle, string][] = [['title', t('vpPcTitle')], ['uploader', `${t('vpPcChannel')} - ${t('vpPcTitle')}`], ['date', `${t('vpPcDate')} ${t('vpPcTitle')}`], ...(list ? [['playlist', `${t('vpPcNumber')} - ${t('vpPcTitle')}`] as [NameStyle, string]] : []), ['custom', t('vpOwnName')]];
  const own = o.name === 'custom' ? ownName(s) : [];
  const rules: [FolderRule, string][] = [['none', t('vpFolderNone')], ['channel', t('vpFolderChannel')], ...(list || o.folder === 'list' ? [['list', t('vpFolderList')] as [FolderRule, string]] : []), ['site', t('vpFolderSite')]];
  return [preview,
    block(t('videoTemplate'), chips(t('videoTemplate'), ...names.map(([k, l]) => chip(l, o.name === k, () => { o.name = k; if (k === 'custom' && !safeTemplate(o.custom)) o.custom = patternOf(['title']); put(); }, { k: `name:${k}` }))), ...own),
    o.name !== 'playlist' || !list ? block(t('vpFolder'), chips(t('vpFolder'), ...rules.map(([k, l]) => chip(l, o.folder === k, () => { o.folder = k; put(); }, { k: `dir:${k}` })))) : null,
    list && o.name !== 'playlist' && !(piecesIn(o.custom)?.includes('number') && o.name === 'custom') ? sw(t('videoNumber'), o.number, (x) => { o.number = x; s.change(); }, t('vpNumberHint'), 'number') : null];
}
/** The pieces tapped, in their order: a tap on one puts it at the end, a tap on a chosen one takes it out. */
function ownName(s: VideoState): HTMLElement[] {
  const o = s.o; const now = piecesIn(o.custom) ?? null; const put = (xs: PieceKey[]) => { o.custom = patternOf(xs); s.change(); s.redraw(); };
  const usable = PIECES.filter((p) => (p !== 'number' && p !== 'list') || s.list); const left = usable.filter((p) => !now?.includes(p));
  const hand = h('input', { type: 'text', class: 'field', dir: 'ltr', value: o.custom, spellcheck: 'false', autocapitalize: 'off', 'aria-label': t('vpByHand'), 'data-k': 'pattern', oninput: () => { o.custom = hand.value; const bad = !!hand.value.trim() && !safeTemplate(hand.value); hand.setAttribute('aria-invalid', String(bad)); wrong.hidden = !bad; s.change(); }, onchange: () => s.redraw() }) as HTMLInputElement;
  const bad = !!o.custom.trim() && !safeTemplate(o.custom); const wrong = h('p', { class: 'vp-note danger', hidden: !bad }, t('vcTemplateBad'));
  return [
    now ? h('div', { class: 'vp-pieces', role: 'group', 'aria-label': t('vpOwnName') }, ...now.map((p, i) => h('button', { type: 'button', class: 'vp-piece', 'data-k': `in:${p}`, 'aria-label': `${t('remove')}: ${t(PIECE[p])}`, disabled: now.length === 1, onclick: () => put(now.filter((_, k) => k !== i)) }, h('span', null, t(PIECE[p])), now.length > 1 ? icon('close') : null))) : note(t('vpOwnHand')),
    chips(t('vpPieces'), ...(now ? left : usable).map((p) => chip(t(PIECE[p]), false, () => put([...(now ?? []), p]), { k: `add:${p}`, ic: 'plus', cls: 'add' }))),
    now ? note(t('vpPiecesHint')) : document.createElement('span'),
    h('details', { class: 'vp-hand', open: !now }, h('summary', null, t('vpByHand'), icon('chevronDown')), hand, wrong)];
}
