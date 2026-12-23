// A PDF's fonts that are not in it: pdf.js draws their text in a stand-in, and this puts a font of the same name in its
// place. (pdf.js draws a missing Arabic font letter by letter, unjoined: for those nothing is put in — said plainly —,
// and where the device's own drawer draws the pages, it keeps drawing a file that has any.)
import type { PdfViewer } from '../formats/pdf';
import { pdfFamily, pdfWorth } from './cssfonts';
import { normFamily } from '../../../../shared/font-ts/normalise';
import type { Lack } from './missing';

interface PdfFont { name?: string; loadedName?: string; missingFile?: boolean; fallbackName?: string; isType3Font?: boolean }
const LOOK = 6; const LETTERS = 90; const ARABIC = /[\u0600-\u06ff\ufb50-\ufdff\ufe70-\ufeff]/;
const puts = new WeakMap<object, string>();
/** Every font named by the pages read so far that no file came with (each PDF font once per style). */
const fontsOf = async (v: PdfViewer, pages: number[]): Promise<{ font: PdfFont; page: number }[]> => {
  const doc = v.document; if (!doc) return []; const seen = new Set<string>(); const out: { font: PdfFont; page: number }[] = [];
  for (const n of pages) {
    const page = await doc.getPage(n).catch(() => null); if (!page) continue; await page.getOperatorList().catch(() => null);
    for (const [id, f] of page.commonObjs as unknown as Iterable<[string, PdfFont | null]>) if (f && typeof f === 'object' && 'missingFile' in f && !seen.has(id)) { seen.add(id); out.push({ font: f, page: n }); }
  }
  return out;
};
const pagesOf = (v: PdfViewer): number[] => { const at = v.current || 1, all = v.total; return [...new Set([at, at + 1, 1, 2, Math.ceil(all / 2), at - 1])].filter((n) => n >= 1 && n <= all).slice(0, LOOK); };

/** The fonts the PDF names and does not hold, on the page open and a few more. */
export async function lacksOf(v: PdfViewer): Promise<Lack[]> {
  const pages = pagesOf(v); const miss = (await fontsOf(v, pages)).filter(({ font: f }) => f.missingFile && !f.isType3Font && f.name && pdfWorth(f.name)); if (!miss.length) return [];
  const text = new Map<string, string>();
  for (const n of pages) { const page = await v.document?.getPage(n).catch(() => null); const c = await page?.getTextContent().catch(() => null); for (const i of c?.items ?? []) if ('str' in i && i.str.trim()) { const had = text.get(i.fontName) ?? ''; if (had.length < LETTERS) text.set(i.fontName, `${had} ${i.str}`.replace(/\s+/g, ' ').trim()); } }
  const out = new Map<string, Lack>();
  for (const { font: f } of miss) { const name = pdfFamily(f.name!); const key = normFamily(name); if (!key) continue; const sample = (text.get(f.loadedName ?? '') ?? '').slice(0, LETTERS); const had = out.get(key); if (had) { if (sample.length > had.sample.length) had.sample = sample; } else out.set(key, { key, name, sample }); }
  for (const x of out.values()) if (ARABIC.test(x.sample) || ARABIC.test(x.name)) x.asIs = true;
  // (Where the device's own drawer draws the file for its Arabic, its other missing fonts stand as it draws them too.)
  if (v.deviceDraws && [...out.values()].some((x) => x.asIs)) for (const x of out.values()) x.asIs = true;
  return [...out.values()];
}
/** The pages drawn with these fonts in place of the missing ones (`null`: as the file draws without any). */
export async function putIn(v: PdfViewer, by: Map<string, string | null>, asIs: boolean): Promise<boolean> {
  if (v.deviceDraws && asIs) return false; let changed = false, any = false; const doc = v.document; if (!doc) return false;
  for (const { font: f } of await fontsOf(v, pagesOf(v))) {
    if (!f.missingFile || !f.name) continue; const css = by.get(normFamily(pdfFamily(f.name))) ?? null; if (css) any = true; if ((puts.get(f) ?? null) === css) continue; changed = true;
    if (css) { Object.defineProperty(f, 'systemFontInfo', { value: { css: `"${css}", ${f.fallbackName ?? 'sans-serif'}`, loadedName: css, src: [], style: null }, configurable: true }); puts.set(f, css); } else { delete (f as { systemFontInfo?: unknown }).systemFontInfo; puts.delete(f); }
  }
  if (changed) v.redraw(any); return true;
}
