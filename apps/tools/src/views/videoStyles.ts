// The video sheet's styles, as text put in the page once: the sheet's own, and the followed channels' lists are drawn with them.
import css from '../styles/videosheet.css' with { type: 'text' };
import { h } from '../ui/dom';

export const styles = (): void => { if (!document.getElementById('videosheet-css')) document.head.append(h('style', { id: 'videosheet-css' }, css as string)); };
