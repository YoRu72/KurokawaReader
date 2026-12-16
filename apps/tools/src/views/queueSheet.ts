// The play queue's sheet (from the library, or the player's episodes): the items in order — dragged by the handle, or
// Alt+↑/↓, or the arrows (ui/reorder.ts) —, each played now or taken off; «Play queue» and «Clear queue» (Undo). From
// the player: the one playing marked, and playing another closes the player first.
import { h, icon, iconButton, openSheet } from '../ui/dom';
import { t, localDigits } from '../i18n';
import { reorderList } from '../ui/reorder';
import { offerUndo } from '../ui/undo';
import * as Q from '../library/queue';
import { playItem, pruneNow } from '../library/queuePlay';

/** What an item is, under its name: «S01 · E02», «Episode 3», «Next episode to watch», «Film». */
export function queueSub(x: Q.QueueItem): string {
  if (x.episode !== undefined) return x.kind === 'tv' ? `S${localDigits(String(x.season ?? 1).padStart(2, '0'))} · E${localDigits(String(x.episode).padStart(2, '0'))}` : t('episodeN', { n: localDigits(x.episode) });
  return x.kind === 'tv' && x.type === 'movie' ? t('queueFilm') : t('queueNextOf');
}

export function queueSheet(o: { leave?: () => void } = {}): void {
  void pruneNow();
  const sh = openSheet(t('queueTitle'), t('close'), { onClose: () => off() }); sh.el.classList.add('q-sheet', 'p12-solid');
  const play = (x: Q.QueueItem) => { sh.close(); void playItem(x, o.leave); };
  const ro = reorderList({ listClass: 'q-list', rowClass: 'q-row', moveLabel: (n) => t('homeRowMove', { name: `⁨${n}⁩` }), move: (id, to) => Q.move(id, to) });
  const hint = h('p', { class: 'hint' }, t('queueHint'));
  const playAll = h('button', { type: 'button', class: 'btn primary q-play-all', onclick: () => { const f = Q.queue()[0]; if (f) play(f); } }, icon('play'), t('queuePlayAll'));
  const clearB = h('button', { type: 'button', class: 'btn tonal q-clear', onclick: () => { const snap = Q.snapshot(); Q.clear(); offerUndo(t('queueCleared'), () => Q.restore(snap)); } }, icon('trash'), t('queueClear'));
  const draw = () => {
    const l = Q.queue(); const now = Q.playingKey();
    hint.hidden = stopRow.hidden = !l.length; playAll.hidden = clearB.hidden = !l.length;
    if (!l.length) { ro.set([]); ro.el.replaceChildren(h('div', { class: 'empty q-empty' }, h('div', { class: 'glyph' }, icon('list')), h('p', null, t('queueEmpty')))); return; }
    ro.set(l.map((x, i) => {
      const cur = Q.keyOf(x) === now;
      const del = iconButton('close', t('queueRemove'), () => { const snap = Q.snapshot(); Q.remove(x.id); offerUndo(t('queueRemoved'), () => Q.restore(snap)); }); del.classList.add('q-del');
      const go = iconButton('play', t('queuePlay'), () => play(x)); go.classList.add('q-go');
      return { key: x.id, label: x.name,
        body: [h('span', { class: 'q-pos', dir: 'ltr' }, localDigits(i + 1)), h('span', { class: 'q-pic' }, x.poster ? h('img', { src: x.poster, alt: '', loading: 'lazy' }) : icon('film')),
          h('span', { class: 'q-text grow' }, h('span', { class: 'q-name', dir: 'auto' }, x.name), h('small', { class: 'src q-sub' }, cur ? [icon('playCircle'), ' ', queueSub(x)] : queueSub(x)))],
        tail: [go, del] };
    }));
    for (const r of Array.from(ro.el.querySelectorAll<HTMLElement>('.q-row'))) r.classList.toggle('on', Q.keyOf(l.find((x) => x.id === r.dataset.k)!) === now);
  };
  const stopIn = h('input', { type: 'checkbox', role: 'switch', 'data-sw': 'queue-stop', onchange: () => Q.setStopAtEnd(stopIn.checked) }) as HTMLInputElement;
  const stopRow = h('label', { class: 'row switch-row q-stop' }, h('span', null, t('queueStopEnd'), h('small', { class: 'src' }, t('queueStopEndHint'))), stopIn);
  const off = Q.onQueue(() => { draw(); stopIn.checked = Q.stopAtEnd(); }); stopIn.checked = Q.stopAtEnd();
  sh.body.append(hint, ro.el, stopRow);
  sh.actions.append(clearB, playAll);
  draw();
}
