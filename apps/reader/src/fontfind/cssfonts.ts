// The fonts a book's styles name, read from their text: every family a rule asks for first, the rules that ask for it,
// and the faces the styles say come with the book. Pure (tests/fontfindlogic.cjs).
import { isBlocked, normFamily } from '../../../../shared/font-ts/normalise';

export interface FaceRule { family: string; /** Its files' addresses as written, the first that is there is drawn. */ src: string[]; local: string[] }
export interface Asked { family: string; selectors: string[] }
const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-(serif|sans-serif|monospace|rounded)|math|emoji|fangsong|inherit|initial|unset|revert(-layer)?|default|none)$/i;
/** Names every reading system draws with its own face: nothing is missing when they are not in the book. */
const USUAL = /^(arial|helvetica|helveticaneue|times|timesnew(roman)?|courier|couriernew|georgia|verdana|tahoma|trebuchetms|symbol|zapfdingbats|segoeui|roboto|applesystem|blinkmacsystemfont)$/;
const unquote = (s: string): string => s.trim().replace(/^(['"])([\s\S]*)\1$/, '$2').replace(/\\([0-9a-f]{1,6})\s?/gi, (_m, x: string) => String.fromCodePoint(parseInt(x, 16) || 0xfffd)).replace(/\\(.)/g, '$1').trim();
/** A list of families split at its commas (a quoted name may hold one). */
export function splitFamilies(list: string): string[] { return (list.match(/"[^"]*"|'[^']*'|[^,]+/g) ?? []).map(unquote).filter(Boolean); }
/** A font shorthand's families: what follows its size. */
const shorthand = (v: string): string => /(?:^|\s)(?:[\d.]+(?:px|pt|pc|em|rem|ex|ch|%|vw|vh|cm|mm|in)|(?:xx?-)?(?:small|large)|medium|smaller|larger)(?:\s*\/\s*[\w.%]+)?\s+([\s\S]+)$/i.exec(v)?.[1] ?? '';
/** (What stands in brackets is one piece: a font written into the styles themselves — url(data:font/ttf;base64,…) — holds
 *  the sign a rule ends with.) */
const decl = (body: string, name: string): string => { let v = ''; for (const m of body.matchAll(new RegExp(`(?:^|;)\\s*${name}\\s*:\\s*((?:"[^"]*"|'[^']*'|\\((?:"[^"]*"|'[^']*'|[^)"'])*\\)|[^;"'(]+)*)`, 'gi'))) v = m[1].replace(/!important/i, '').trim(); return v; };

export function fontsInCss(css: string): { faces: FaceRule[]; asked: Asked[] } {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/<!--|-->/g, ' '); const faces: FaceRule[] = []; const asked = new Map<string, Asked>();
  for (const m of text.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const head = m[1].split(';').pop()!.trim(); const body = m[2];
    if (/@font-face$/i.test(head)) {
      const family = unquote(decl(body, 'font-family')); if (!family) continue; const src = decl(body, 'src') || body;
      faces.push({ family, src: [...src.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/gi)].map((x) => x[1] ?? x[2] ?? x[3] ?? '').filter(Boolean), local: [...src.matchAll(/local\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*))\s*\)/gi)].map((x) => (x[1] ?? x[2] ?? x[3] ?? '').trim()).filter(Boolean) }); continue;
    }
    if (!head || head.startsWith('@')) continue; const first = splitFamilies(decl(body, 'font-family') || shorthand(decl(body, 'font')))[0]; if (!first || GENERIC.test(first) || /^var\(/i.test(first)) continue;
    const k = first.toLowerCase(); const x = asked.get(k) ?? { family: first, selectors: [] }; asked.set(k, x); if (!x.selectors.includes(head)) x.selectors.push(head);
  }
  return { faces, asked: [...asked.values()] };
}
/** Whether these are a font's bytes: a file scrambled for one shop's reader is not, and the book's text is not drawn in it. */
export const isFontFile = (b: Uint8Array): boolean => b.length > 40 && /^(\0\x01\0\0|OTTO|true|ttcf|wOFF|wOF2)$/.test(String.fromCharCode(b[0], b[1], b[2], b[3]));
/** A family worth looking for: a real name, not a usual one, not one this app never draws. */
export const worthFinding = (family: string): boolean => { const n = normFamily(family); return n.length > 1 && !GENERIC.test(family.trim()) && !USUAL.test(n) && !isBlocked(family); };
/** A PDF's font name as a family: without the mark of a subset, its style parted from it. */
export function pdfFamily(name: string): string { return name.replace(/^[A-Z]{6}\+/, '').replace(/^\*+/, '').replace(/,/g, ' ').replace(/[-_]?(PS)?MT$/, '').replace(/[-_]+/g, ' ').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/\s+/g, ' ').trim(); }
/** The fourteen fonts every PDF reader carries, by the names files give them. */
const BASE14 = /^(arial|helvetica|times(newroman)?|courier(new)?|symbol|zapfdingbats|wingdings|webdings)(ps|mt|psmt)?((bold|italic|oblique|roman|regular)(mt)?)*$/;
export const pdfWorth = (name: string): boolean => { const n = name.replace(/^[A-Z]{6}\+/, '').toLowerCase().replace(/[^a-z0-9\u0600-\u06ff\u3040-\u9fff\uac00-\ud7af]/g, ''); return n.length > 1 && !BASE14.test(n) && worthFinding(pdfFamily(name)); };
