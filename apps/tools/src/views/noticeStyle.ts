// The style of what tells: the settings page, the list of notices, a manga's bell. Put in with the first of them.
import css from '../styles/notices.css' with { type: 'text' };
import { h } from '../ui/dom';

export function noticeStyle(): void { if (!document.getElementById('kt-notices-css')) document.head.append(h('style', { id: 'kt-notices-css' }, css)); }
