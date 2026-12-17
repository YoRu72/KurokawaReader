// The Diary's calendar on a phone: one month at a time, a day a cell wide enough to tap (the year's heatmap squares are
// 12 px there), shaded by the episodes watched that day; arrows and a sideways swipe change the month, and a tap on a
// day lists what was watched below (the list itself drawn by the caller, shared with the year view).
import { h, iconButton } from '../ui/dom';
import { t, localDigits, dateLocale, getLang, countEpisodes } from '../i18n';
import type { DiaryDay } from './guide';
import { weekStartPref, shiftMonth, monthCells, weekdayOrder, level, dayKey } from './monthGrid';

export function diaryMonth(days: Map<string, DiaryDay>, showDay: (key: string) => void): HTMLElement {
  const now = new Date(); const today = dayKey(now.getFullYear(), now.getMonth(), now.getDate());
  let y = now.getFullYear(); let m = now.getMonth(); let picked = '';
  const ws = weekStartPref(getLang()); const box = h('div', { class: 'diary-month', 'data-no-page-swipe': '' });
  const isLast = () => y === now.getFullYear() && m === now.getMonth();
  const go = (delta: number) => { const n = shiftMonth(y, m, delta); if (n.y * 12 + n.m > now.getFullYear() * 12 + now.getMonth()) return; y = n.y; m = n.m; draw(true); };
  const count = (key: string) => { const d = days.get(key); return d ? d.items.reduce((s, x) => s + Math.max(1, x.episodes.length), 0) : 0; };
  const pick = (key: string) => { picked = key; for (const c of box.querySelectorAll<HTMLElement>('.dm-day')) c.setAttribute('aria-pressed', String(c.dataset.day === key)); showDay(key); };
  const draw = (moved = false) => {
    const fullDate = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'long', day: 'numeric', month: 'long' });
    const wd = new Intl.DateTimeFormat(dateLocale('prose'), { weekday: 'short' });
    // (1 Jan 2023 was a Sunday: weekday i's name from the 1st + i.)
    const head = weekdayOrder(ws).map((i) => h('span', { class: 'dm-wd', 'aria-hidden': 'true' }, wd.format(new Date(2023, 0, 1 + i))));
    const cells = monthCells(y, m, ws).map((key) => {
      if (!key) return h('span', { class: 'dm-day empty', 'aria-hidden': 'true' });
      const n = count(key); const d = Number(key.slice(8));
      return h('button', { type: 'button', class: `dm-day l${level(n)}` + (key === today ? ' today' : ''), 'data-day': key, 'aria-pressed': String(key === picked), 'aria-label': fullDate.format(new Date(`${key}T12:00:00`)) + (n ? ` · ${countEpisodes(n)}` : ''), ...(key === today ? { 'aria-current': 'date' } : {}), onclick: () => pick(key) },
        h('span', { class: 'dm-n' }, localDigits(d, 'prose')), n ? h('small', { class: 'dm-c' }, localDigits(n, 'prose')) : null);
    });
    const next = iconButton('chevronRight', t('next'), () => go(1)); next.disabled = isLast();
    box.replaceChildren(
      h('div', { class: 'season-head dm-head' }, iconButton('chevronLeft', t('back'), () => go(-1)), h('h2', { 'aria-live': 'polite' }, new Intl.DateTimeFormat(dateLocale('prose'), { month: 'long', year: 'numeric' }).format(new Date(y, m, 15))), next),
      h('div', { class: 'dm-grid', role: 'group' }, ...head, ...cells));
    // (A month opened shows its latest day with something watched; today when this month has none yet.)
    const prefix = `${y}-${String(m + 1).padStart(2, '0')}`;
    if (moved || !picked) { const recent = [...days.keys()].filter((k) => k.startsWith(prefix)).sort().pop(); pick(recent ?? (isLast() ? today : `${prefix}-01`)); } else pick(picked);
  };
  // A sideways swipe: toward the reading's end is the next month (leftward in English, rightward in Arabic).
  let sx = 0, sy = 0, on = false;
  box.addEventListener('touchstart', (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; on = e.touches.length === 1; }, { passive: true });
  box.addEventListener('touchend', (e) => {
    if (!on) return; on = false; const p = e.changedTouches[0]; const dx = p.clientX - sx, dy = p.clientY - sy;
    if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    const rtl = getComputedStyle(box).direction === 'rtl'; go((dx < 0) !== rtl ? 1 : -1);
  }, { passive: true });
  draw(); return box;
}
