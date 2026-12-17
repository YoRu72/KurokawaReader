// The playlist (another player's Playlist sheet): «3 of 40» in its title, each file numbered with its picture, the one
// playing marked, what was watched ticked and how far into the others; a tap plays it. Dragged by its handle (or moved
// with the arrow keys) to a new place; «Select» to take several out of the queue at once. A search box from twelve up.
import { h, icon, iconButton, toast } from '../../ui/dom';
import { foldIncludes } from '../../util/arNorm';
import { t, localDigits } from '../../i18n';
import { openMenu } from './host';
import { memoryOfSource, type PlayerSource } from '../source';

export function playlistMenu(src: PlayerSource, play: (it: PlayerSource) => void): void {
  const list = src.playlist ?? []; const isCur = (it: PlayerSource) => it.url === src.url;
  const title = () => t('plCount', { i: localDigits(list.findIndex(isCur) + 1), n: localDigits(list.length) });
  const m = openMenu(`${t('playlist')} · ${title()}`, { id: 'playlist', size: 'tall' });
  const box = h('div', { class: 'dest-list kt-playlist' }); let q = ''; let selecting = false; const picked = new Set<PlayerSource>();
  const setTitle = () => { const el = m.el.querySelector('.sheet-head h3'); if (el) el.textContent = `${t('playlist')} · ${title()}`; };
  // (Pictures from the library's own reader: a local file's frame or cover; an address keeps the film icon.)
  let thumbOf: ((v: { id: number; path: string; mtime: number; size: number; name: string }) => HTMLElement) | null = null;
  void import('../../views/videosLocal').then((x) => { thumbOf = x.thumb; draw(); }).catch(() => undefined);
  const move = (from: number, to: number) => { if (to < 0 || to >= list.length || from === to) return; const [it] = list.splice(from, 1); list.splice(to, 0, it); setTitle(); draw(); (box.querySelector(`[data-i="${to}"] .kt-pl-drag`) as HTMLElement | null)?.focus(); };
  const draw = () => box.replaceChildren(...list.map((it, i) => ({ it, i })).filter(({ it }) => foldIncludes(it.name, q)).map(({ it, i }) => {
    const seen = memoryOfSource(it); const cur = isCur(it); const on = picked.has(it);
    const pic = it.localPath && thumbOf ? thumbOf({ id: 0, path: it.localPath, mtime: 0, size: 0, name: it.name }) : h('span', { class: 'video-thumb' }, icon('film'));
    pic.classList.add('kt-pl-thumb'); if (seen?.pos && seen.duration && !seen.watched) pic.append(h('i', { class: 'video-prog', style: { width: `${Math.min(100, (seen.pos / seen.duration) * 100)}%` } }));
    const handle = q || selecting ? null : h('span', { class: 'kt-pl-drag', role: 'button', tabindex: '0', 'aria-label': t('plDrag'), title: t('plDrag') }, icon('menu'));
    const row = h('div', { class: 'dest-row kt-plrow' + (cur ? ' on' : '') + (on ? ' sel' : ''), 'data-i': String(i), 'aria-current': cur ? 'true' : null, 'aria-selected': selecting ? String(on) : null, 'data-seen': seen?.watched ? 'watched' : seen?.pos && seen.duration ? 'part' : null },
      h('button', { type: 'button', class: 'grow plain kt-pl-main', onclick: () => { if (selecting) { if (cur) { toast(t('plNotCurrent')); return; } if (on) picked.delete(it); else picked.add(it); paintBar(); draw(); return; } m.close(); if (!cur) play(it); } },
        h('span', { class: 'ep-num', dir: 'ltr' }, localDigits(i + 1)), pic, h('span', { class: 'name grow', dir: 'auto' }, it.name),
        cur ? icon('play') : seen?.watched ? icon('check') : seen?.pos && seen.duration ? h('small', { class: 'src', dir: 'ltr' }, `${localDigits(Math.round((seen.pos / seen.duration) * 100))}%`) : null),
      handle);
    if (handle) {
      handle.addEventListener('keydown', (e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); move(i, i + (e.key === 'ArrowUp' ? -1 : 1)); } });
      // (Dragged: the row follows the finger; where it is let go is its new place.)
      handle.addEventListener('pointerdown', (e) => {
        e.preventDefault(); handle.setPointerCapture(e.pointerId); row.classList.add('dragging'); const rows = [...box.children] as HTMLElement[]; const y0 = e.clientY; let to = i;
        const mv = (ev: PointerEvent) => { const dy = ev.clientY - y0; row.style.transform = `translateY(${dy}px)`; const mid = ev.clientY; to = i; for (const r of rows) { const k = Number(r.dataset.i); if (r === row) continue; const b = r.getBoundingClientRect(); if (k > i && mid > b.top + b.height / 2) to = Math.max(to, k); if (k < i && mid < b.top + b.height / 2) to = Math.min(to, k); } };
        const up = () => { handle.removeEventListener('pointermove', mv); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up); row.classList.remove('dragging'); row.style.transform = ''; move(i, to); if (to === i) draw(); };
        handle.addEventListener('pointermove', mv); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
      });
    }
    return row;
  }));
  // «Select» — several taken out of the queue at once (never the one playing).
  const bar = h('div', { class: 'row kt-pl-bar' });
  const paintBar = () => bar.replaceChildren(...(selecting ? [
    h('span', { class: 'grow src' }, t('plSelected', { n: localDigits(picked.size) })),
    h('button', { type: 'button', class: 'btn text small', onclick: () => { for (const it of list) if (!isCur(it)) picked.add(it); paintBar(); draw(); } }, t('vlSelectAll')),
    h('button', { type: 'button', class: 'btn tonal small danger', disabled: !picked.size, onclick: () => { const n = picked.size; for (let i = list.length - 1; i >= 0; i--) if (picked.has(list[i])) list.splice(i, 1); picked.clear(); selecting = false; setTitle(); paintBar(); draw(); toast(t('plRemoved', { n: localDigits(n) })); } }, icon('trash'), t('plRemove')),
    iconButton('close', t('cancel'), () => { selecting = false; picked.clear(); paintBar(); draw(); }),
  ] : [h('span', { class: 'grow' }), ...(list.length > 1 ? [h('button', { type: 'button', class: 'btn text small', onclick: () => { selecting = true; paintBar(); draw(); } }, icon('check'), t('plSelect'))] : [])]));
  paintBar(); m.body.append(bar);
  if (list.length >= 12) m.body.append(h('input', { type: 'search', class: 'kt-pl-search', dir: 'auto', placeholder: t('search'), 'aria-label': t('search'), oninput: (e: Event) => { q = (e.target as HTMLInputElement).value; draw(); } }));
  draw(); m.body.append(box);
  requestAnimationFrame(() => box.querySelector('.on')?.scrollIntoView({ block: 'center' }));
}
