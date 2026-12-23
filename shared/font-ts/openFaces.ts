// Well-known open fonts (their licences allow anybody to use and share them), each by its look (kind.ts): one of them
// is offered, or taken, in the place of a font found nowhere. The weight is the one it is drawn at, measured on its
// letters, for a family of one weight; a family of several is asked for the nearest («Cairo Black»). Names only: the
// files come from the same sources as any other font. Pure; tests/fontnetkind.cjs.
import { nearness, type Hand, type Look } from './kind';
import { isBlocked, normFamily } from './normalise';

export interface OpenFace { family: string; look: Look; /** The weights it is made in; none: one only. */ weights?: number[]; /** For Chinese, Japanese and Korean: whose letters it has. */ of?: string }
/** family | kind | weights («100-900» or the one it is drawn at) | width | whose letters */
const TABLE: Record<Hand, string> = {
  arabic: `Noto Naskh Arabic|naskh|400-700|100
Scheherazade New|naskh|400-700|95
Markazi Text|naskh|400-700|90
Mirza|naskh|400-700|95
Noto Kufi Arabic|kufi|100-900|105
Reem Kufi|kufi|400-700|110
Kufam|kufi|400-900|105
Aref Ruqaa|ruqaa|400,700|95
Lalezar|display|=770|95
Rakkas|display|=650|95
Jomhuria|display|=600|85
Katibeh|thuluth|=430|95
Vibes|diwani|=200|95
Gulzar|nastaliq|=360|80
Noto Nastaliq Urdu|nastaliq|400-700|90
Cairo|modern|200-900|100
Tajawal|modern|200-500,700-900|105
Changa|modern|200-800|110
Vazirmatn|modern|100-900|105
IBM Plex Sans Arabic|modern|100-700|105
Baloo Bhaijaan 2|modern|400-800|105
Lemonada|hand|300-700|115
Playpen Sans Arabic|hand|100-800|105`,
  latin: `Inter|sans|100-900|100
Montserrat|sans|100-900|112
Oswald|sans|200-700|72
Barlow Condensed|sans|100-900|77
Roboto Condensed|sans|100-900|86
Archivo Black|sans|=900|118
Anton|display|=850|66
Bebas Neue|display|=580|58
Bangers|display|=760|60
Luckiest Guy|display|=900|88
Titan One|display|=900|108
Creepster|display|=800|62
Black Ops One|display|=860|122
UnifrakturCook|display|=670|84
Abril Fatface|display|=700|105
Comic Neue|hand|300,400,700|99
Patrick Hand|hand|=480|84
Caveat|hand|400-700|90
Kalam|hand|300,400,700|92
Permanent Marker|hand|=800|90
Dancing Script|hand|400-700|95
Great Vibes|hand|=250|86
Pacifico|hand|=740|92
EB Garamond|serif|400-800|98
Merriweather|serif|300-900|108
Playfair Display|serif|400-900|98
Roboto Slab|serif|100-900|103
JetBrains Mono|mono|100-800|104
Courier Prime|mono|400,700|122
Special Elite|mono|=430|110`,
  cjk: `Noto Sans JP|gothic|100-900|100|japanese
Dela Gothic One|gothic|=900|120|japanese
Noto Serif JP|mincho|200-900|100|japanese
Shippori Mincho|mincho|400-800|100|japanese
M PLUS Rounded 1c|round|100,300-500,700-900|100|japanese
Zen Maru Gothic|round|300-500,700,900|100|japanese
Mochiy Pop One|round|=850|106|japanese
Yuji Syuku|brush|=400|105|japanese
Yuji Boku|brush|=480|110|japanese
Klee One|brush|400,600|100|japanese
Noto Sans KR|gothic|100-900|100|korean
Black Han Sans|gothic|=900|105|korean
Noto Serif KR|mincho|200-900|100|korean
Nanum Myeongjo|mincho|400,700,800|100|korean
Jua|round|=760|100|korean
Nanum Pen Script|brush|=430|90|korean
Nanum Brush Script|brush|=400|90|korean
Noto Sans SC|gothic|100-900|100|chinese
Noto Serif SC|mincho|200-900|100|chinese
ZCOOL KuaiLe|round|=570|100|chinese
Ma Shan Zheng|brush|=560|90|chinese
Zhi Mang Xing|brush|=510|85|chinese`,
};
const span = (s: string): number[] => s.split(',').flatMap((x) => { const [a, z] = x.split('-').map(Number); const out: number[] = []; for (let w = a; w <= (z ?? a); w += 100) out.push(w); return out; });
const read = (hand: Hand): OpenFace[] => TABLE[hand].split('\n').map((l) => { const [family, kind, w, width, of] = l.split('|'); const one = w.startsWith('='); return { family, look: { [hand]: kind, weight: one ? Number(w.slice(1)) : null, width: Number(width), sure: 1 } as Look, ...(one ? {} : { weights: span(w) }), ...(of ? { of } : {}) }; });
const made: Partial<Record<Hand, OpenFace[]>> = {};
export const openFaces = (hand: Hand): OpenFace[] => (made[hand] ??= read(hand).filter((x) => !isBlocked(x.family)));
/** The words sources and files write a weight in. */
const WORD: Record<number, string> = { 100: 'Thin', 200: 'ExtraLight', 300: 'Light', 400: '', 500: 'Medium', 600: 'SemiBold', 700: 'Bold', 800: 'ExtraBold', 900: 'Black' };
const LANG: [RegExp, string][] = [[/japanese/, 'japanese'], [/korean/, 'korean'], [/chinese/, 'chinese']];
/** Styles with one open face made for them, by a word of the name asked. */
const SPECIAL: [RegExp, string][] = [[/old english|fraktur|black ?letter|english towne|gothic ?ka/i, 'UnifrakturCook'], [/typewriter|elite/i, 'Special Elite'], [/stencil|army|military|ops/i, 'Black Ops One'], [/horror|creep|blood|chiller/i, 'Creepster'], [/marker/i, 'Permanent Marker'], [/comic ?book|manga|anime ?ace|wild ?words/i, 'Bangers'], [/script|calligraph|edwardian|zapfino/i, 'Dancing Script']];
/** One offered: the name to ask for it by (its weight's word in it), its look and how near it is. */
export interface Offer { family: string; ask: string; look: Look; score: number }
/** The open fonts nearest a look, nearest first (those about as near in the list's own order: the best drawn first); `subsets`: of the lines (whose Chinese, Japanese or Korean letters). */
export function nearestOpen(asked: Look, hand: Hand, subsets?: string[], max = 4, name = ''): Offer[] {
  const special = SPECIAL.find(([r]) => r.test(name))?.[1];
  const lang = hand === 'cjk' ? LANG.find(([r]) => subsets?.some((x) => r.test(x)))?.[1] ?? 'japanese' : null; const want = asked.weight ?? 400;
  return openFaces(hand).filter((x) => !lang || x.of === lang).map((x): Offer => {
    const w = x.weights ? [...x.weights].sort((a, b) => Math.abs(a - want) - Math.abs(b - want) || b - a)[0] : x.look.weight!; const look = { ...x.look, weight: w };
    return { family: x.family, ask: x.weights && WORD[w] ? `${x.family} ${WORD[w]}` : x.family, look, score: Math.min(1, nearness(asked, look, hand) + (x.family === special ? 0.2 : 0)) };
  }).sort((a, b) => Math.round(b.score * 20) - Math.round(a.score * 20)).slice(0, max);
}
const BY = (): Map<string, OpenFace> => (byName ??= new Map((['arabic', 'latin', 'cjk'] as Hand[]).flatMap((h) => openFaces(h)).map((x) => [normFamily(x.family), x]))); let byName: Map<string, OpenFace> | null = null;
/** The look of one of them by its name (what a file under it is, without reading it). */
export const openLook = (family: string): OpenFace | undefined => BY().get(normFamily(family));
