// Plain text, Markdown and HTML.
import { marked } from 'marked';
import type { FlowHandler, FlowRender, RenderContext, TocItem } from './types';
import { titleFromFileName } from './types';
import { collectImages, decodeText, el, markDirections, oldParagraphStarts, RULE_LINE, sanitize, textToParagraphs, tocFromHeadings } from './shared';
import { isChapterLine } from './titles';

export const txtHandler: FlowHandler = {
  kind: 'flow',
  format: 'txt',
  async readMeta(file, fileName) {
    const text = await decodeText(file.slice(0, 4000), { partial: file.size > 4000 });
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    // (A web novel's head names it: «书名：…», «Title: …», «العنوان: …».)
    const named = lines.slice(0, 30).map((l) => /^(?:书名|書名|标题|標題|题名|題名|タイトル|제목|العنوان|title)\s*[:：]\s*(.+)$/iu.exec(l)?.[1].trim()).find((x) => x && x.length < 120);
    if (named) return { title: named };
    // (The first line — past a ruler line of «=====» — with a letter in it, of any script: without the u flag, \W
    // counted every Arabic or Japanese letter as punctuation, and such a book was named after its file.)
    const first = lines.find((l) => l.length > 0 && l.length < 120 && !RULE_LINE.test(l));
    return { title: first && /\p{L}/u.test(first) ? first : titleFromFileName(fileName) };
  },
  async render(file, ctx): Promise<FlowRender> {
    const root = el('div', 'kr-content kr-text');
    const text = await decodeText(file);
    textToParagraphs(text, root);
    const rtl = markDirections(root);
    const oldBlocks = oldParagraphStarts(text) ?? undefined;
    return { element: root, toc: chapterLines(root, ctx), images: [], rtl, dispose: () => undefined, ...(oldBlocks ? { oldBlocks } : {}) };
  },
};

/** A plain text's contents: its lines that name a chapter («第一章 …» between its «#####» lines, «Chapter 3»), each
 *  at its paragraph — when there are two or more (a text without them had no contents, and still has none). */
function chapterLines(root: HTMLElement, ctx: RenderContext): TocItem[] {
  const items: TocItem[] = [];
  root.querySelectorAll<HTMLElement>('p.kr-txt').forEach((p, i) => {
    const line = (p.textContent ?? '').split('\n').find((l) => isChapterLine(l));
    if (!line) return;
    if (!p.id) p.id = ctx.id(`txt-c${i}`);
    items.push({ label: line.trim(), depth: 0, anchor: p.id });
  });
  return items.length >= 2 ? items : [];
}

export const mdHandler: FlowHandler = {
  kind: 'flow',
  format: 'md',
  async readMeta(file, fileName) {
    const text = await decodeText(file.slice(0, 4000), { partial: file.size > 4000 });
    const m = /^#\s+(.+)$/m.exec(text);
    return { title: m ? m[1].trim() : titleFromFileName(fileName) };
  },
  async render(file, ctx): Promise<FlowRender> {
    const root = el('div', 'kr-content kr-md');
    root.innerHTML = await marked.parse(await decodeText(file), { gfm: true, breaks: false });
    sanitize(root, false);
    const rtl = markDirections(root);
    return { element: root, toc: tocFromHeadings(root, ctx, 'md'), images: collectImages(root, ctx, 'md'), rtl, dispose: () => undefined };
  },
};

export const htmlHandler: FlowHandler = {
  kind: 'flow',
  format: 'html',
  async readMeta(file, fileName) {
    const text = await decodeText(file.slice(0, 20000), { partial: file.size > 20000 });
    const m = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(text);
    return { title: m ? m[1].replace(/\s+/g, ' ').trim() : titleFromFileName(fileName) };
  },
  async render(file, ctx): Promise<FlowRender> {
    const doc = new DOMParser().parseFromString(await decodeText(file), 'text/html');
    const root = el('div', 'kr-content kr-html');
    const body = doc.body;
    body.querySelectorAll('img').forEach((img) => { if (!/^data:/i.test(img.getAttribute('src') ?? '')) img.remove(); });
    sanitize(body, false);
    while (body.firstChild) root.appendChild(body.firstChild);
    const rtl = markDirections(root);
    return { element: root, toc: tocFromHeadings(root, ctx, 'html'), images: collectImages(root, ctx, 'html'), rtl, dispose: () => undefined };
  },
};
