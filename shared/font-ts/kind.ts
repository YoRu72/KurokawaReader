// What a font looks like, in a few words: its kind for each script (naskh, kufi…; sans, serif…; gothic, mincho…), how
// heavy it is drawn and how wide — read from the file (its names, OS/2, and the letters themselves measured) or, when
// there is no file, from the words of the name a subtitle asks. Two such descriptions are compared to find the
// nearest font when the one asked is found nowhere: a heavy display title is not drawn in thin text letters.
// Pure; tests/fontnetkind.cjs.
import { cmapOf, facesOf, inkOf, nameId, namesOfFace, tableOf, u16, widthsOf } from './sfnt';
import { normFamily, weightOf } from './normalise';
import { letterWeight, partsOf } from './match';

export type Hand = 'arabic' | 'latin' | 'cjk';
export type ArabicKind = 'naskh' | 'kufi' | 'ruqaa' | 'diwani' | 'thuluth' | 'nastaliq' | 'hand' | 'modern' | 'display';
export type LatinKind = 'sans' | 'serif' | 'display' | 'hand' | 'mono';
export type CjkKind = 'gothic' | 'mincho' | 'round' | 'brush';
export type AnyKind = ArabicKind | LatinKind | CjkKind;
export interface Look {
  arabic?: ArabicKind; latin?: LatinKind; cjk?: CjkKind;
  /** How heavy it is drawn, on the scale of weights (400 a text face, 900 a black one); null: not known. */
  weight: number | null;
  /** Its width against a usual face's, in hundredths (100: as wide; 75: condensed); null: not known. */
  width: number | null;
  italic?: boolean;
  /** How far the kind is known: 1 said by its name or its file, 0.5 usual for its foundry, 0 not known. */
  sure: number;
}

/* ---------- the words of a name ---------- */
type Rule<K> = [K, RegExp];
/** (In order: the first that is there. Compared with the name in small letters, its words apart: « foo bar ».) */
const ARABIC_WORDS: Rule<ArabicKind>[] = [
  ['nastaliq', /nasta.?l(ee|i)q|nastal[iy]|noori|gulzar|نستعليق/], ['ruqaa', /r(u|e|i|o)(q|k)(a{0,2}.?a|a|ah|aa?h)(?= |$)|req.?a|رقع/], ['diwani', /d(i|ee)w?v?an|ديوان/],
  ['thuluth', /th?(u|o)l(u|o)?th?(?= |$)|sols(?= |$)|ثلث/], ['kufi', /k(u|oo|ou)f|كوف|andalus|andalous|أندلس|اندلس/], ['display', / (titr|title|titles|headline|poster|display|fantasy|decorative|deco) | عنوان|عناوين|جزيره|jazeera|lalezar|rakkas|jomhuria/],
  ['hand', /handwrit|marker|crayon|khat yad|خط يد|بخط/], ['naskh', /nas(k|c)h|naskhi|نسخ|quran|qur.an|mushaf|qalam|uthman|othman|hafs|warsh|عثماني|قرآن|قران|traditional arabic|simplified arabic|arabic typesetting|majalla|adobe arabic|scheherazade|lateef|lotus|mitra|nazanin|badr|zar(?= |$)|nassim|mohanad|times|noor/],
  ['modern', / (sans|ui|dinar|din|neo|cairo|tajawal|almarai|dubai|yekan|iransans|vazir|vazirmatn|traffic|koodak|tahoma|arial|helvetica|frutiger|univers|segoe|hacen|bukra|dax|flat|round|rounded|transparent|geeza|baghdad|mudir|matn|greta) /],
];
const LATIN_WORDS: Rule<LatinKind>[] = [
  ['mono', / (mono|monospace|monospaced|code|console|consolas|terminal|typewriter|courier|menlo|monaco|fixedsys|fixed|elite) /], ['hand', /handwrit| (hand|script|marker|brush|chalk|chalkboard|pen|pencil|crayon|cursive|calligraphy|calligraphic|signature|comic|comics|scribble|ink|letters|sketch|note|notes|diary|schoolbell|kristen|segoe print|bradley|papyrus|mistral|zapfino|chancery) /],
  ['display', / (display|impact|poster|headline|title|stencil|retro|horror|graffiti|fraktur|blackletter|old english|english towne|decorative|fat|ultra|blocks?|pixel|bebas|bangers|cooper|bauhaus|stamp|cartoon|arcade|western|titling|gothic?ka|harlow|jokerman|ravie|showcard|snap itc) /],
  ['serif', / slab |(?:^.{0,4}|(?! sans).{5}) serif /], ['sans', / (sans|grotesk|grotesque|gothic|helvetica|arial|verdana|tahoma|calibri|myriad|futura|gill|franklin|univers|frutiger|roboto|inter|din|trebuchet|segoe|lato|montserrat|open|noto|corbel|candara|lucida|avenir|optima|eurostile|bank|century|ui|neue|proxima|interstate) /],
  ['serif', / (serif|roman|times|garamond|georgia|caslon|baskerville|bodoni|didot|minion|palatino|book|bookman|antiqua|slab|trajan|cambria|constantia|schoolbook|rockwell|clarendon|goudy|cochin|perpetua|charter|new york|caladea|tinos|gelasio) /],
];
const CJK_WORDS: Rule<CjkKind>[] = [
  ['round', /maru|round|yuan(?= |$)|seurat|gulim|soge?i?e? ?round|丸|圆|圓|둥근|굴림| (jun|pop|kyuthin) /], ['brush', /brush|gyo ?sho|reisho|kaisho|kaiti| (kai|xing|xingkai|li|lishu|cao|kaishu|biaukai|dfkai|kyokasho|kyoukasho|mouhitsu|sousho|hakushu|pen|gungsuh|gungseo) |楷|行書|行书|隷書|隶书|隸書|草書|毛筆|教科書|붓|궁서/],
  ['mincho', /min ?cho|ming|myeong ?jo|myung ?jo|batang| (min|song|sung|serif|ryumin|kozmin|matisse|shueimin|simsun|nsimsun|stsong|fangsong|pmingliu|mingliu) |kozmin|ryumin|hiramin|明朝|明體|明体|宋|仿宋|명조|바탕|본명조/],
  ['gothic', /goth?ic|gosic|kaku|ゴシック|角ゴ|黑|黒体|고딕|돋움|dotum| (hei|heiti|yahei|jhenghei|simhei|meiryo|goth|folk|rodin|newrodin|shingo|shin go|kakumin|ud|sans|cjk|malgun|nanum|yu|biz) |shingo|kozgo|hiragino|meiryo|osaka/],
];
/** Whole names subtitle files ask for whose words do not say it, or whose drawn weight or width is far from usual. */
const KNOWN: Record<string, Partial<Look>> = {
  'Impact': { latin: 'display', weight: 850, width: 78 }, 'Haettenschweiler': { latin: 'display', weight: 800, width: 62 }, 'Arial Black': { latin: 'sans', weight: 900, width: 118 }, 'Arial Narrow': { latin: 'sans', weight: 400, width: 82 }, 'Cooper Black': { latin: 'display', weight: 900 },
  'Comic Sans MS': { latin: 'hand', weight: 400 }, 'Chalkboard SE': { latin: 'hand' }, 'Marker Felt': { latin: 'hand', weight: 600 }, 'Bookman Old Style': { latin: 'serif' }, 'Copperplate Gothic Bold': { latin: 'display', weight: 700 }, 'Lucida Handwriting': { latin: 'hand' }, 'Lucida Console': { latin: 'mono' }, 'Lucida Bright': { latin: 'serif' },
  'Old English Text MT': { latin: 'display' }, 'Edwardian Script ITC': { latin: 'hand', weight: 300 }, 'Monotype Corsiva': { latin: 'hand' }, 'Vivaldi': { latin: 'hand' }, 'Gabriola': { latin: 'hand' }, 'Segoe Script': { latin: 'hand' }, 'Segoe Print': { latin: 'hand' }, 'Ink Free': { latin: 'hand' }, 'Agency FB': { latin: 'sans', width: 76 },
  'Traditional Arabic': { arabic: 'naskh', weight: 400 }, 'Simplified Arabic': { arabic: 'naskh', weight: 400 }, 'Arabic Transparent': { arabic: 'naskh', weight: 400 }, 'Arabic Typesetting': { arabic: 'naskh', weight: 350 }, 'Andalus': { arabic: 'kufi', weight: 400 }, 'Aldhabi': { arabic: 'display', weight: 400 }, 'Farah': { arabic: 'display' }, 'Al Nile': { arabic: 'naskh' }, 'Nadeem': { arabic: 'naskh' }, 'Waseem': { arabic: 'ruqaa' }, 'Mishafi': { arabic: 'diwani' }, 'Al Tarikh': { arabic: 'thuluth' }, 'Baghdad': { arabic: 'kufi' }, 'Damascus': { arabic: 'modern' }, 'Al Bayan': { arabic: 'naskh' }, 'Geeza Pro': { arabic: 'naskh' },
  'GE SS Two': { arabic: 'modern' }, 'GE SS Text': { arabic: 'modern' }, 'GE SS Unique': { arabic: 'modern' }, 'AL-Mateen': { arabic: 'display', weight: 800 }, 'Mudir MT': { arabic: 'display', weight: 600 }, 'Shorooq': { arabic: 'display', weight: 700 }, 'B Titr': { arabic: 'display', weight: 900 }, 'B Koodak': { arabic: 'modern', weight: 700 }, 'B Traffic': { arabic: 'modern', weight: 400 }, 'Bahij Titr': { arabic: 'display', weight: 900 }, 'Hacen Liner XXL': { arabic: 'display', weight: 800 }, 'KacstTitle': { arabic: 'display', weight: 800 }, 'KacstPoster': { arabic: 'display', weight: 800 }, 'KacstDecorative': { arabic: 'display' }, 'KacstBook': { arabic: 'naskh' }, 'KacstOne': { arabic: 'naskh' }, 'KacstLetter': { arabic: 'naskh' }, 'KacstArt': { arabic: 'display', weight: 700 },
  'Meiryo': { cjk: 'gothic' }, 'SimSun': { cjk: 'mincho' }, 'SimHei': { cjk: 'gothic', weight: 600 }, 'KaiTi': { cjk: 'brush' }, 'FangSong': { cjk: 'mincho', weight: 300 }, 'Gulim': { cjk: 'round' }, 'Batang': { cjk: 'mincho' }, 'Dotum': { cjk: 'gothic' }, 'Gungsuh': { cjk: 'brush' }, 'Malgun Gothic': { cjk: 'gothic' }, 'Microsoft YaHei': { cjk: 'gothic' }, 'Microsoft JhengHei': { cjk: 'gothic' }, 'PMingLiU': { cjk: 'mincho' }, 'MingLiU': { cjk: 'mincho' }, 'HGSoeiKakupoptai': { cjk: 'round', weight: 800 }, 'Yu Mincho': { cjk: 'mincho' }, 'Osaka': { cjk: 'gothic' }, 'DFKai-SB': { cjk: 'brush' },
};
const KNOWN_BY = new Map(Object.entries(KNOWN).map(([k, v]) => [normFamily(k), v]));
/** What a foundry's faces are when the name says nothing (their mark before the name — match.ts). */
const HOUSE: Record<string, Partial<Look>> = { af: { arabic: 'display', weight: 700 }, mcs: { arabic: 'display', weight: 700 }, acs: { arabic: 'display', weight: 700 }, skr: { arabic: 'display', weight: 700 }, aga: { arabic: 'display', weight: 600 }, ge: { arabic: 'modern' }, '29lt': { arabic: 'modern' }, jf: { arabic: 'modern' }, b: { arabic: 'naskh' }, w: { arabic: 'naskh' }, kfgqpc: { arabic: 'naskh', weight: 400 }, ah: { arabic: 'display', weight: 700 } };
const ARABIC_LETTERS = /[\u0600-\u06ff]/; const CJK_LETTERS = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
/** Words that say an Arabic face even where the kind word is one both scripts use («sans», «display»). */
const ARABIC_SAID = /arab|عرب|farsi|persian|urdu|quran|kurd/;
const CJK_SAID = /(^| )(jp|kr|sc|tc|cjk|std|stdn|pro|pron|pr5n?|pr6n?|japanese|korean|chinese)( |$)/;
/** A name's words apart, in small letters, a space at each end. */
const spaced = (s: string): string => ` ${s.normalize('NFKC').replace(/[\u064b-\u065f\u0670\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/(\p{Lu})(\p{Lu}\p{Ll})/gu, '$1 $2').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()} `;
const ruled = <K,>(rules: Rule<K>[], w: string): K | undefined => rules.find(([, r]) => r.test(w))?.[0];
/** (A title face is drawn heavy even where its name does not say so.) */
const TITLE_WORD = / (titr|titles?|titling|headline) | عنوان|عناوين/; const HEAVY_WORD = / (fat|poster|heavy|black|ultra|extrabold|super) /; const WIDTHS: [RegExp, number][] = [[/ultra ?condensed|compressed|extra ?condensed/, 60], [/semi ?condensed/, 88], [/condensed| (cond|cn|narrow) /, 76], [/ultra ?(expanded|extended)|extra ?(expanded|extended)/, 140], [/expanded|extended| wide /, 122]];

/** What a name says of the look of its font. `script`: of the lines it draws, when known (a plain «Foo Sans» of an
 *  Arabic line is read as an Arabic face). */
export function lookOfName(name: string, script?: Hand): Look {
  const known = KNOWN_BY.get(normFamily(name)); const p = partsOf(name); const w = spaced(name); const ar = ARABIC_LETTERS.test(name) || ARABIC_SAID.test(w); const cj = p.cjk || CJK_LETTERS.test(name) || CJK_SAID.test(w);
  const out: Look = { weight: weightOf(name) ?? letterWeight(name) ?? (HEAVY_WORD.test(w) ? 850 : TITLE_WORD.test(w) ? 750 : null), width: WIDTHS.find(([r]) => r.test(w))?.[1] ?? null, sure: 0, ...(/ (italic|oblique|slanted) /.test(w) ? { italic: true } : {}) };
  const a = script === 'latin' && !ar ? undefined : ruled(ARABIC_WORDS, w), l = ruled(LATIN_WORDS, w), c = ruled(CJK_WORDS, w); const house = HOUSE[p.foundry];
  // (A kind only one script has says the script by itself; one several have — sans, display, hand — says it only with it.)
  const own = a && !['modern', 'display', 'hand'].includes(a);
  if (a && !cj && (own || ar || script === 'arabic' || house?.arabic)) { out.arabic = a; out.sure = 1; }
  if (c && !own && (cj || script === 'cjk' || ['mincho', 'round', 'brush'].includes(c) && /mincho|maru|明朝|楷|宋/.test(w))) { out.cjk = c; out.sure = 1; }
  if (l && !own && !out.cjk) { out.latin = l; out.sure = Math.max(out.sure, script && script !== 'latin' && !out[script] ? 0.5 : 1); }
  if (!out.arabic && house?.arabic && !cj) { out.arabic = house.arabic; out.weight ??= house.weight ?? null; out.sure = Math.max(out.sure, 0.5); }
  if (!out.cjk && cj && !out.arabic) { out.cjk = 'gothic'; out.sure = Math.max(out.sure, 0.3); }
  // (A Latin kind for an Arabic or a Japanese line: the nearest kind there.)
  if (script === 'arabic' && !out.arabic && out.latin) out.arabic = ({ sans: 'modern', mono: 'modern', serif: 'naskh', hand: 'hand', display: 'display' } as const)[out.latin];
  if (script === 'cjk' && !out.cjk && out.latin) out.cjk = ({ sans: 'gothic', mono: 'gothic', serif: 'mincho', hand: 'brush', display: 'gothic' } as const)[out.latin];
  if (known) Object.assign(out, Object.fromEntries(Object.entries(known).filter(([k]) => !(k === 'weight' && out.weight))), { sure: 1 });
  return out;
}

/* ---------- the file ---------- */
/** Average stroke thickness against the height of the small letters → the weight it is drawn at (measured on text faces
 *  of every weight). Half of it against the height small letters usually have (`usual`, of the em): a tall condensed face
 *  is drawn thicker at the same size than its proportions say. */
const STROKES: [number, number][] = [[0.055, 100], [0.09, 200], [0.118, 300], [0.138, 400], [0.162, 500], [0.181, 600], [0.203, 700], [0.236, 800], [0.275, 900]];
const AR_STROKES: [number, number][] = [[0.05, 100], [0.075, 200], [0.095, 300], [0.13, 400], [0.155, 500], [0.18, 600], [0.215, 700], [0.255, 800], [0.3, 900]];
const heft = (t: number, h: number, em: number, usual: number): number => (t / h + (em ? t / (em * usual) : t / h)) / 2;
function onScale(x: number, s: [number, number][]): number {
  if (x <= s[0][0]) return s[0][1]; for (let i = 1; i < s.length; i++) if (x <= s[i][0]) { const [a, b] = [s[i - 1], s[i]]; return Math.round((a[1] + ((x - a[0]) / (b[0] - a[0])) * (b[1] - a[1])) / 10) * 10; } return s[s.length - 1][1];
}
/** What a font file looks like (its first face, or the one of a collection named `family`). */
export function lookOfFile(b: Uint8Array, family?: string): Look {
  const fs = facesOf(b); if (!fs.length) return { weight: null, width: null, sure: 0 };
  const f = (family && fs.length > 1 && fs.find((x) => namesOfFace(b, x).some((n) => [1, 4, 16].includes(n.id) && normFamily(n.text) === normFamily(family)))) || fs[0];
  const n = namesOfFace(b, f); const own = [nameId(n, 16, 1), nameId(n, 17, 2)].filter(Boolean).join(' '); const cmap = cmapOf(b, f); const has = (cp: number): boolean => !!cmap && cmap.glyph(cp) > 0;
  const ar = has(0x628) && has(0x645), la = has(0x61) && has(0x6e), cj = has(0x65e5) || has(0x3042) || has(0xac00) || has(0x4e00);
  const said = lookOfName(own || family || '', ar && !la ? 'arabic' : cj ? 'cjk' : undefined);
  const os = tableOf(b, f, 'OS/2'); const cls = os && os.length > 31 ? os[30] : 0; const pan = os && os.length >= 42 ? [...os.subarray(32, 42)] : []; const nominal = os && os.length > 5 ? u16(os, 4) : 0;
  const out: Look = { weight: null, width: null, sure: 0, ...(os && os.length > 63 && u16(os, 62) & 1 || said.italic ? { italic: true } : {}) };
  let ink: ReturnType<typeof inkOf> = null; try { ink = inkOf(b, f); } catch { /* not read */ } const adv = widthsOf(b, f);
  const look = (s: string): { t: number; h: number; adv: number; flat: number } | null => {
    let t = 0, h = 0, a = 0, fl = 0, k = 0; for (const ch of s) { const g = cmap?.glyph(ch.codePointAt(0)!) ?? 0; let i = null; try { i = g ? ink?.(g) ?? null : null; } catch { i = null; } if (!i || !i.h) continue; t += (2 * i.area) / i.edge; h += i.h; a += adv?.advance(g) ?? 0; fl += i.flat; k++; } return k >= 3 ? { t: t / k, h: h / k, adv: a / k, flat: fl / k } : null;
  };
  // Latin letters
  if (la) {
    const m = look('noeasu'); if (m) { out.weight = onScale(heft(m.t, m.h, adv?.em ?? 0, 0.52), STROKES); out.width = Math.max(40, Math.min(180, Math.round((m.adv / m.h) * 98))); }
    const I = (() => { const g = cmap!.glyph(0x49); try { return g ? ink?.(g) ?? null : null; } catch { return null; } })(); const fill = I && I.w * I.h ? I.area / (I.w * I.h) : 0;
    const one = adv && ['i', 'm', 'w', 'l'].every((c) => adv.advance(cmap!.glyph(c.codePointAt(0)!)) === adv.advance(cmap!.glyph(0x61)));
    const plain = (!said.latin || said.latin === 'sans') && pan[0] !== 3 && pan[0] !== 4;
    out.latin = plain && (one || pan[3] === 9) ? 'mono' : said.latin ?? (m && m.flat < 0.08 ? ((out.weight ?? 400) >= 700 ? 'display' : 'hand') : pan[0] === 3 || cls === 10 ? 'hand' : pan[0] === 4 || cls === 9 ? 'display' : pan[0] === 2 && pan[1] >= 11 || cls === 8 ? 'sans' : pan[0] === 2 && pan[1] >= 2 || (cls >= 1 && cls <= 7 && cls !== 6) ? 'serif' : fill > 0 && fill < 0.75 ? 'serif' : m ? 'sans' : undefined);
  }
  // Arabic letters: a built face (kufi, modern) has long straight edges, a written one hardly any (measured on forty)
  if (ar) {
    const m = look('بسمدوه'); const w = m ? onScale(heft(m.t, m.h, adv?.em ?? 0, 0.58), AR_STROKES) : null; if (out.weight === null) out.weight = w;
    out.arabic = said.arabic ?? (m ? (m.flat > 0.18 ? 'modern' : (w ?? 400) >= 650 ? 'display' : 'naskh') : undefined);
  }
  if (cj) {
    // (One written stroke — 一 —: a bar in a gothic face, thin with a triangle at its end in a mincho one, uneven and
    // thick in a brush one.)
    const g = cmap!.glyph(0x4e00); let i = null; try { i = g ? ink?.(g) ?? null : null; } catch { i = null; } const fill = i && i.w * i.h ? i.area / (i.w * i.h) : 0; const thin = i && i.w ? i.area / i.w / i.w : 0;
    out.cjk = said.cjk && said.sure > 0.3 ? said.cjk : i ? (fill > 0.93 ? (i.flat > 0.9 ? 'gothic' : 'round') : fill < 0.72 && thin < 0.06 ? 'mincho' : 'brush') : said.cjk;
  }
  // (The letters could not be measured: what the file says of itself.)
  out.weight ??= said.weight ?? (nominal >= 1 && nominal <= 1000 ? nominal : null);
  if (out.width === null && os && os.length > 7) { const w = u16(os, 6); if (w >= 1 && w <= 9) out.width = [50, 62, 75, 88, 100, 112, 125, 150, 200][w - 1]; }
  out.sure = out.arabic || out.latin || out.cjk ? Math.max(said.sure, 0.6) : 0;
  return out;
}

/* ---------- how near two looks are ---------- */
const NEAR: Record<string, number> = {
  'naskh thuluth': 0.6, 'diwani thuluth': 0.55, 'hand ruqaa': 0.7, 'diwani ruqaa': 0.6, 'kufi modern': 0.7, 'display kufi': 0.65, 'display modern': 0.55, 'modern naskh': 0.5, 'naskh nastaliq': 0.5, 'nastaliq ruqaa': 0.5, 'display hand': 0.5, 'hand diwani': 0.55, 'display thuluth': 0.45, 'display ruqaa': 0.45, 'display diwani': 0.45, 'naskh ruqaa': 0.45, 'kufi naskh': 0.35,
  'sans mono': 0.5, 'mono sans': 0.5, 'display sans': 0.6, 'sans serif': 0.35, 'display serif': 0.45, 'mono serif': 0.35, 'hand sans': 0.35, 'hand serif': 0.3,
  'gothic round': 0.7, 'brush mincho': 0.55, 'brush round': 0.35, 'gothic mincho': 0.35, 'mincho round': 0.3, 'brush gothic': 0.3,
};
const kindNear = (a?: string, b?: string): number => (!a || !b ? 0.4 : a === b ? 1 : NEAR[`${a} ${b}`] ?? NEAR[`${b} ${a}`] ?? 0.3);
/** How near a font's look is to the one asked, for lines of a script: 1 the same, 0 nothing alike. */
export function nearness(asked: Look, have: Look, script: Hand): number {
  const wa = asked.weight ?? 400, wh = have.weight ?? 400; const kind = kindNear(asked[script], have[script]);
  const weight = 1 - Math.min(1, Math.abs(wa - wh) / 500); const width = 1 - Math.min(1, Math.abs((asked.width ?? 100) - (have.width ?? 100)) / 60);
  return 0.55 * kind + 0.33 * weight + 0.12 * width;
}
/** Whether a name says enough of its look for a font to be taken by it (else one is only offered). */
export const tellsLook = (l: Look, script: Hand): boolean => !!l[script] && l.sure >= 0.5;
/** The script a line of these subsets is drawn in (normalise.ts subsetsFor), and whether it is mostly Arabic. */
export function handOf(subsets: string[] | undefined, ar?: boolean | null): Hand {
  if (ar) return 'arabic'; if (ar === false && !subsets?.some((x) => /japanese|korean|chinese/.test(x))) return 'latin';
  if (subsets?.some((x) => /japanese|korean|chinese/.test(x))) return 'cjk'; return subsets?.includes('arabic') ? 'arabic' : 'latin';
}
