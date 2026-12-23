// The styles of the downloads menu and its sheets, as text: CSS of a lazy module would land in app.css. (Apart from the
// menu, so that the options and «Free up space» do not bring the whole downloads menu with them.)
import css from '../styles/stages.css' with { type: 'text' };
import { h } from '../ui/dom';
export function stagesCss(): void { if (!document.getElementById('stages-css')) document.head.append(h('style', { id: 'stages-css' }, css as string)); }
