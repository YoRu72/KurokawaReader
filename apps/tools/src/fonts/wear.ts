// The Fonts page's styles, put on once: by the page, and by its choice sheets when the player opens them.
import css from '../styles/fonts-page.css' with { type: 'text' };
import { h } from '../ui/dom';

export function wearStyles(): void { if (!document.getElementById('fp-css')) document.head.append(h('style', { id: 'fp-css' }, css as unknown as string)); }
