import { familyFor, onFontsChange } from './fonts';
import { ensureFont } from './slim';
import { onPhone } from './platform';
import type { PlacedItem } from './ui/placeditems';
import { DEFAULT_FLOW_BUTTONS, DEFAULT_PDF_BUTTONS, buttonsMigrated, type PlacedButton, type BarAt, type BarLook } from './readbuttons';
// Visual settings for the reading surface, persisted in localStorage and
// applied as CSS custom properties on the .reader element.

export type Theme = 'grey' | 'dark' | 'black' | 'slate' | 'night' | 'sepia' | 'moon' | 'paper' | 'mintpaper' | 'rosepaper' | 'light' | 'olive' | 'amber' | 'forest' | 'plum' | 'sand' | 'ink' | 'coffee' | 'lavender' | 'sky' | 'charcoal' | 'nord' | 'dracula' | 'solardark' | 'gruvbox' | 'solarlight' | 'cream' | 'peach' | 'custom';
export type Texture = 'none' | 'paper' | 'linen' | 'parchment';
export type UiMode = 'system' | 'light' | 'dark' | 'page';
export type Accent = 'graphite' | 'aqua' | 'teal' | 'gold' | 'coral' | 'rose' | 'mint' | 'violet' | 'olive' | 'sand' | 'mono' | 'custom';
export type Orientation = 'auto' | 'portrait' | 'landscape';
export type LatinFont = 'merriweather' | 'termes' | 'classic' | 'lora' | 'literata' | 'garamond' | 'crimson' | 'gelasio' | 'vollkorn' | 'bitter' | 'sourceserif' | 'atkinson' | 'inter' | 'serif' | 'sans' | 'publisher' | (string & {});
export type ArabicFont = 'uthman' | 'sultan' | 'naskh' | 'publisher' | (string & {});
export type TapAction = 'none' | 'menu' | 'next' | 'prev' | 'nextChapter' | 'prevChapter' | 'bookmark' | 'toc' | 'search' | 'options' | 'speak' | 'autoScroll' | 'fullscreen' | 'dayNight' | 'statusLine';
/** The reading bar's items as it came before they could be chosen: the chapter and the page in it at the start;
 *  the minutes left (once a reading speed is known), the clock, the battery and the book's percentage at the end. The
 *  rest are there to be switched on. */
export const DEFAULT_STATUS_ITEMS: PlacedItem[] = [
  { id: 'chapter', on: true, at: 'start' }, { id: 'page', on: true, at: 'start' },
  { id: 'timeChapter', on: true, at: 'end' }, { id: 'clock', on: true, at: 'end' }, { id: 'battery', on: true, at: 'end' }, { id: 'bookPct', on: true, at: 'end' },
  { id: 'title', on: false, at: 'start' }, { id: 'chapterLeft', on: false, at: 'end' }, { id: 'chapterPct', on: false, at: 'end' },
  { id: 'bookPage', on: false, at: 'end' }, { id: 'bookLeft', on: false, at: 'end' }, { id: 'timeBook', on: false, at: 'end' },
];
/** A set of settings from before the reading bar's items (no `statusItems` in it) that had the minutes left switched
 *  off: the same bar, without that item. Anything else is left as it is. */
export function barItemsMigrated<T extends Partial<VisualSettings>>(v: T, base: PlacedItem[] = DEFAULT_STATUS_ITEMS): T {
  if (!v || typeof v !== 'object' || 'statusItems' in v || v.showTimeLeft !== false) return v;
  return { ...v, statusItems: base.map((x) => (x.id === 'timeChapter' ? { ...x, on: false } : { ...x })) };
}
export const DEFAULT_TAP_ZONES: TapAction[] = ['prev', 'prev', 'prev', 'menu', 'menu', 'menu', 'next', 'next', 'next'];
export type CjkFont = 'system' | 'mincho' | 'gothic' | 'publisher' | (string & {});

export interface VisualSettings {
  theme: Theme;
  /** A night theme between two hours of the day ("22:00"–"06:30"), the page's theme the rest of the time. */
  nightSchedule: boolean;
  nightFrom: string;
  nightTo: string;
  nightTheme: Theme;
  /** The theme a day/night tap left (to come back to). */
  dayTheme?: Theme;
  /** A reminder to rest the eyes every so many minutes of reading (0: none). */
  eyeRestMinutes: number;
  latinFont: LatinFont;
  arabicFont: ArabicFont;
  cjkFont: CjkFont;           // Japanese, Chinese and Korean books
  headingsFont: boolean;      // the chosen reading fonts apply to headings too (else headings keep the default faces)
  fontSize: number;       // px
  lineHeight: number;     // unitless
  /** Font thickness (ReadEra's): a weight for variable fonts, 300–700; 400 is as the font comes. */
  fontWeight: number;
  /** Android: the Back button leaves the app only when pressed twice (ReadEra's). */
  doubleBackExit: boolean;
  /** Where «Search the web» from a selection goes. */
  searchEngine: 'duckduckgo' | 'google' | 'bing' | 'wikipedia' | 'yandex' | 'baidu';
  paragraphSpacing: number; // em
  textWidth: number;      // px
  margin: number;         // px
  /** «book»: as the book sets each block; «smart»: justified, a paragraph whose stretched gaps would be too wide set
   *  ragged; «justify»: justified whatever the gaps (each with the gaps made as even as they can be, src/ui/smartjustify.ts). */
  align: 'book' | 'smart' | 'justify' | 'start' | 'center';
  /** «Largest word gap» of justified text: the spaces set a little narrower (tight, medium) so a line takes in another
   *  word before it is stretched, and the stretch a paragraph may open before smart justify sets it ragged. */
  justifyGap: 'tight' | 'medium' | 'loose';
  publisherStyles: boolean;
  dimImages: boolean;
  hyphenate: boolean;      // words broken at line ends (with or without book formatting)
  /** Chapter titles and heading-like lines: centred, at the start, or as the book places them. */
  chapterTitles: 'center' | 'start' | 'book';
  /** The label of a chapter's title («Chapter 1», «الفصل الأول») hidden when the title has more (the name shown too). */
  hideChapterWord: boolean;
  /** The book's own relative sizes, bold and italic (its inline styles and stylesheet), under the reader's size. */
  bookSizes: boolean;
  /** A paragraph's large first letter (a drop cap the book sets): bold at the text's size, as the book sets it, or plain. */
  firstLetter: 'bold' | 'book' | 'plain';
  wordSpacing: number;    // em
  letterSpacing: number;  // em
  pdfInvert: boolean;
  pdfBar: 'auto' | 'row' | 'rows' | 'side';
  /** Which side the upright bar stands on: «start» or «end» (mirrored right to left); «right» and «left» as an older
   *  version chose, kept as they look. */
  pdfBarSide: 'right' | 'left' | 'start' | 'end';
  pdfBarRow: 'bottom' | 'top';       // where the lying bar goes   // the PDF page bar: two rows when the screen is upright and one when it is wide, or fixed
  pdfPinchZoom: boolean;    // two-finger zoom in PDFs (on by default since 0.32)
  pdfAutoCrop: boolean;     // show only each page's printed area (margins cropped), at a common width
  pdfPageNumbers: boolean;  // page number badge on each PDF page
  pdfNoteStyle: 'badge' | 'pin' | 'dot';  // how PDF notes are drawn on the page
  autoScrollSpeed: number; // px per second
  /* Background systems */
  customBg: string;        // hex, used by theme 'custom'
  customFg: string;
  texture: Texture;
  textureOpacity: number;  // 0–1
  bgImage: boolean;        // a picture is stored in IndexedDB under 'bg-image'
  bgImageOpacity: number;  // 0–1
  bgBlur: number;          // px
  bgShade: number;         // 0–0.8 dark veil over the picture
  bgSaturate: number;      // 0–2 colour saturation of the picture
  bgPosition: 'center' | 'top' | 'bottom';
  bgFit: 'cover' | 'contain' | 'tile';
  /* Comfort */
  warmth: number;          // 0–0.6 amber overlay
  dimOverlay: number;      // 0–0.7 darkening overlay
  /* Interface */
  uiMode: UiMode;
  accent: Accent;
  accentCustom: string;    // hex, used when accent === 'custom'
  orientation: Orientation;
  highlightColor: 'amber' | 'rose' | 'mint' | 'sky' | 'violet';
  /* Overrides that apply on top of any theme ('' = theme default) */
  fgOverride: string;
  linkOverride: string;    // link colour on top of any theme ('' = theme's)
  selOverride: string;     // selection colour ('' = the accent's)
  /** The reader's own themes, saved by name; `myTheme` is the one in force (theme 'custom' then carries its colours). */
  myThemes: { id: string; name: string; bg: string; fg: string; link: string; sel: string }[];
  myTheme: string;
  indent: number;          // first-line indent of paragraphs, em (0 = none)
  dropCap: boolean;        // a large first letter at the start of a chapter
  bookFormat: boolean;     // printed-book formatting in one switch: justified, hyphenated, indented paragraphs
  customCss: string;       // the reader's own CSS for the text (scoped to the book's content)
  smartTypography: boolean; // curly quotes, dashes and ellipses in the text
  focusMode: boolean;      // the paragraph being read stands out; the rest of the page is dimmed
  readingRuler: boolean;   // a clear band that follows the pointer or the last touch; the rest dimmed a little
  vocabSave: boolean;      // words looked up go into the vocabulary notebook
  bgOverride: string;
  /* Reading flow */
  readingMode: 'chapters' | 'flow' | 'continuous';   // flow: chapter by chapter, the next one loads when you scroll past the end
  hideSystemBars: boolean;
  /* Library */
  libraryView: 'cards' | 'chips';
  /** Volumes of one series shown as one card on the library page. */
  groupSeries: boolean;
  /** A card for the books lying on the device (its Download folder) on the library page. */
  deviceShelf: boolean;
  autoUpdateCheck: boolean;
  updateChannel: 'stable' | 'beta';   // beta: pre-releases too
  updateEvery: 'launch' | 'daily' | 'weekly'; // how often the start-up check runs
  updateAutoDownload: boolean;       // the update fetched in the background (desktop: installed on quit; Android: offered ready to install)
  /** Android: which installer takes the update — Kurokawa Installer (the Tools app's, when it is on the phone) or the system's. */
  updateInstaller: 'kurokawa' | 'system';
  /** Long work (conversions) shows its progress in notifications. */
  jobNotify: boolean;
  tapToTurn: boolean;
  /** A picture in a book opens on its own, to pinch and zoom, when tapped. */
  pictureZoom: boolean;
  /** What a tap does in each of nine zones of the page (rows top to bottom, left to right), when tapping turns pages. */
  tapZones: TapAction[];
  turnAnimation: 'none' | 'slide' | 'fade';   // when a tap or key moves a screen
  showStatusLine: boolean;
  /** (Before 0.61: the minutes left in the chapter on the status line. Now an item of `statusItems`; read once, to
   *  carry an older choice over — see barItemsMigrated.) */
  showTimeLeft: boolean;
  /** What the reading bar (the status line) shows, in what order, at which place along it — src/ui/readbar.ts. */
  statusItems: PlacedItem[];
  /** The reading bar stays when a tap hides the rest of the chrome (immersive reading). */
  statusImmersive: boolean;
  importButton: 'chips' | 'top' | 'fab';
  /** A computer's window (the desktop shell that draws its own bar — src/ui/winbar.ts): the app's own title bar in the
   *  theme's colours, or the system's frame. */
  titleBarKind: 'own' | 'system';
  /** The app's own bar without a surface: the window's buttons float over the top of the page. */
  titleBarClear: boolean;
  /** The app's icon and name at the start of its own (solid) bar; off, the sidebar keeps them. */
  titleBarName: boolean;
  appName: 'auto' | 'en' | 'ar' | 'ja' | 'zh' | 'ko';   // launcher name on the device (Android)
  importMode: 'link' | 'copy';   // keep imported files where they are (Android/desktop) or copy them into the app
  translator: 'builtin' | 'system';
  snapStyle: 'plain' | 'card';
  snapWatermark: boolean;
  /** «Text as image» drawn with the book's own formatting (its paragraphs, alignment, bold, italic, sizes), not plain. */
  snapBookFormat: boolean;
  /** «Text as image» set as the reader's own page sets it (font, size, spacing, alignment, colours): on by default. */
  snapReading: boolean;
  snapQuote: boolean;               // «Text as image»: the words as a quote on an old page (src/quote), when that was the last pick
  pdfSnapKind: 'page' | 'card';      // «Text as image» on a PDF: the page itself cut out, or the words set again on a card
  pdfSnapCut: 'column' | 'words';    // the cut: whole lines across the text column, or only the words picked (the rest masked)
  pdfSnapCaption: boolean;           // the book's title and the page number under the cut
  invertLineArt: boolean;
  snapFolder: string;
  formatFilter: string[];
  shelves: { id: string; name: string; formats: string[]; statuses: string[]; tag: string | null; /** the languages chosen (none or missing: any) */ languages?: string[] }[]; // saved filter sets
  showProgress: boolean;      // a book's progress on its cover
  showDone: boolean;          // the 'read' mark on its cover
  doneMark: 'beside' | 'below' | 'topLeft' | 'bottom';   // where that mark sits
  statusFilter: string[];     // 'unread' | 'reading' | 'finished'
  languageFilter: string[];   // the library's language filter: base language codes, 'unknown' for books without one (none: any)
  readingGoalMinutes: number; // daily reading goal in minutes, 0 = off
  yearGoalBooks: number;      // books to finish this year, 0 = no goal
  calendar: 'gregory' | 'hijri' | 'both';
  /** The interface's style (src/readertheme/, over the shared src/theme/): 'classic' (the app as it always was), or a frosted-glass style's id;
   *  and how much it blurs ('auto': as this device can afford — src/theme/themes.ts resolveBlur). */
  uiStyle: string;
  glassBlur: 'auto' | 'full' | 'reduced' | 'off';
  /** The book page kept matched to the interface's style: a style chosen brings its page theme (readertheme/pagetheme.ts). */
  pageFollowsStyle: boolean;
  darkTone: 'dim' | 'grey' | 'black'; // the dark interface's surfaces: near-black, Material grey, or pure black (OLED)
  arDigits: 'auto' | 'western' | 'eastern'; // digits in the Arabic interface: 0–9 throughout (the default), ١٢٣ throughout, or 'auto' (123 for data, ١٢٣ in prose)
  sizeUnits: 'latin' | 'arabic'; // KB/MB/GB, or كيلوبايت/ميغابايت/قيقابايت in Arabic
  bookPage: 'chaptered' | 'always' | 'never'; // open a book's own page (chapters, tracking) before the reader
  anilistEnabled: boolean; // AniList tracking shown in the app
  anilistClientId: string; // the reader's own AniList API client
  incognito: boolean;         // reading leaves no trace: no history, reading stats or AniList progress (Mihon's incognito mode)
  anilistAutoProgress: boolean; // chapters read in the app sent to AniList as progress // how dates are written: the civil calendar, the Hijri (Umm al-Qura), or both
  keepAwake: boolean;         // screen wake lock while reading
  edgeBrightness: boolean;    // left-edge swipe adjusts dimming
  brightnessMode: 'app' | 'device';   // what the swipe (and dimming) controls: the reader's overlay or the screen itself
  pinchText: boolean;         // two-finger pinch changes the text size
  speechRate: number;
  speechScope: 'chapter' | 'book';   // read aloud stops at the end of the chapter, or carries on to the end of the book         // read-aloud speed, 0.5–2
  speechVoice: string;        // voice name, '' = system default for the language
  openLastOnLaunch: boolean;  // reopen the last book when the app starts
  coverSize: 'small' | 'medium' | 'large';
  gridColumns: number;     // library cards per row (0: as many as fit)
  /** How a card looks: title below the cover, over it, the cover alone, or a list of rows. */
  cardLook: 'comfortable' | 'compact' | 'cover' | 'list';
  showQuote: boolean;      // a line from the reader's highlights on the library page, a new one each day
  // AI (chapter translation, AI voices)
  aiProvider: 'gemini' | 'openai' | 'anthropic' | 'openrouter' | 'opencode' | 'custom' | 'local';
  /** Custom APIs kept (any OpenAI-, Anthropic- or Gemini-style service), and the one in use. */
  aiCustomApis?: { id: string; name: string; style: 'openai' | 'anthropic' | 'gemini'; base: string; key: string; model: string; headers?: string }[]; aiCustomId?: string;
  localEngine: 'device' | 'server';
  localModel: string;
  localServer: string;
  localServerModel: string;
  localTranslateModel: string; // the server model that translates ('' = TranslateGemma when it is there, else the main model)
  aiKey: string;
  aiModel: string;
  aiBaseUrl: string;
  aiPrompt: string;
  /** The glossary's Retranslate: the reader's own instructions ('' or absent: the default); «{lang}» in it is the language translated into. */
  aiGlossPrompt?: string;
  aiPromptPrefill: boolean;   // show the built-in instructions in the box, ready to be extended
  aiTarget: string;           // target language code
  aiTask: 'translate' | 'furigana';  // what the chapter pass does
  /** The translator: the translation in place of the text or under it; the book, the chapter and the lines
   *  before given as context; italics and bold kept; paragraphs already in the target script left; requests at
   *  once; the next chapter translated ahead while this one is read. */
  aiDisplay?: 'replace' | 'bilingual'; /** Titles: translated with the original beneath, translated only, or left as they are. */ aiTitles?: 'both' | 'translation' | 'original'; /** Names the translator meets put in the book's glossary on their own (off until chosen). */ aiAutoGlossary?: boolean; /** The glossary's names marked in the text with a dotted underline (on unless false). */ glossMarks?: boolean; /** A tap on a name of the glossary opens its entry (on unless false). */ glossTap?: boolean; /** A new volume with no glossary: its series' glossary taken by itself ('auto', the default), offered ('ask'), or never looked for. */ aiVolGlossary?: 'auto' | 'ask' | 'never'; aiContext?: boolean; aiKeepStyle?: boolean; aiSkipSame?: boolean; aiParallel?: number; aiPrefetch?: boolean; /** Before a translation: gather the part's names into the glossary — ask (default), do it by itself, or never (a book's own choice, kept with it, wins). */ aiGatherNames?: 'ask' | 'always' | 'never'; /** Translate the chapter by itself when a book opens (off until chosen). */ aiAutoStart?: boolean; /** …and gather its names first (on unless false). */ aiAutoGather?: boolean;
  furigana: boolean;
  autoReadings: boolean;      // show furigana / pinyin as soon as CJK text is selected          // show ruby readings in Japanese books
  aiTtsModel: string;
  aiVoice: string;
  speechEngine: 'system' | 'ai' | 'kitten';
  /** KittenTTS on the device: the model downloaded and chosen, its voice and speed. */
  kittenModel: string;
  kittenVoice: string;
  kittenSpeed: number;
  /** (Before the buttons could be placed: the ids of the floating toolbar's buttons, in order. Kept in step with
   *  `readerButtons` for an older version reading the same settings; read once to carry an older choice over.) */
  readerToolbar: string[];
  /** Where each of a flowing book's actions lives — top bar (start, end), toolbar, «More», hidden — in order
   *  (src/readbuttons.ts). */
  readerButtons: PlacedButton[];
  /** A PDF's, the same way (its toolbar is the page bar). */
  pdfButtons: PlacedButton[];
  /** Where a flowing book's toolbar stands, and how it looks (a floating pill, or docked the full width/height). */
  toolbarAt: BarAt;
  toolbarLook: BarLook;
  /** A PDF page bar's look (where it stands is `pdfBar`, `pdfBarRow`, `pdfBarSide`). */
  pdfBarLook: BarLook;
  systemFonts: string[];      // system font families picked on desktop
  highlightPalette: Record<'amber' | 'rose' | 'mint' | 'sky' | 'violet', string>;
  shortcuts: Record<string, string>;   // user rebindings, id → combo
  // Cloud sync
  syncProvider: 'none' | 'dropbox' | 'webdav' | 'folder';
  syncAuto: boolean;
  syncDropboxKey: string;
  syncDropboxRefresh: string;
  syncWebdavUrl: string;
  syncWebdavUser: string;
  syncWebdavPass: string;
  syncFolder: string;
  syncLastAt: number;
  volumeKeys: boolean;        // page turning with volume keys (Android)
  /** The volume keys the other way round: volume up forward, volume down back. */
  volumeSwap: boolean;
  /** Back (the phone's button or gesture, a computer's back) leaves a book only when pressed twice within 2 s. */
  backTwiceLeave: boolean;
  /** Android: a band in the middle of each side edge kept from the system's back gesture while sideways swipes
   *  turn chapters and the bars are hidden, so a swipe begun there reaches the page. Off by default (0.61.1). */
  edgeGuard: boolean;
  /** A sideways swipe turns the chapter while a book is read chapter by chapter (a phone). */
  swipeTurn: boolean;
  /** How short or quick a sideways swipe may be and still turn (views/reader.ts SWIPE). */
  swipeSensitivity: 'low' | 'normal' | 'high';
  /** The comic reader (src/views/comic.ts), its modes numbered as the reader it is modelled on numbers them: 1 left
   *  to right, 2 right to left, 3 vertical (one page per screen), 4 a long strip (no gaps), 5 continuous vertical (a
   *  gap between pages). The default mode; a book's own is kept with it (Book.prefs.comicMode — 0 or none: this). */
  comicMode: 1 | 2 | 3 | 4 | 5;
  /** A page turned by a tap, key or button slides (one page per screen). */
  comicTransitions: boolean;
  /** How a page is fitted to the screen (one page per screen). */
  comicScale: 'fit' | 'stretch' | 'width' | 'height' | 'original' | 'smart';
  /** Where a page larger than the screen starts: by the reading direction, or always the left, right, centre. */
  comicZoomStart: 'auto' | 'left' | 'right' | 'center';
  /** Zoomed in, a tap on a side moves one screen that way, and turns the page only at its edge. */
  comicNavPan: boolean;
  /** A wide page shown whole eases in to fill the screen's height, from where reading starts. */
  comicLandscapeZoom: boolean;
  /** A double tap zooms in the long strip. */
  comicStripZoom: boolean;
  /** The tap zones (src/comic/zones.ts: 0 default, 1 L-shaped, 2 Kindle-like, 3 edge, 4 right and left, 5 none), one
   *  page per screen and in the strip, and their inversion. */
  comicZonesPaged: 0 | 1 | 2 | 3 | 4 | 5;
  comicZonesStrip: 0 | 1 | 2 | 3 | 4 | 5;
  /** The zones used before tapping was switched off (5): had again when it is switched on. */
  comicZonesPagedWas: 0 | 1 | 2 | 3 | 4 | 5;
  comicZonesStripWas: 0 | 1 | 2 | 3 | 4 | 5;
  comicInvertPaged: 'none' | 'h' | 'v' | 'both';
  comicInvertStrip: 'none' | 'h' | 'v' | 'both';
  /** The page number («3 / 40») over the page. */
  comicPageNumber: boolean;
  /** The page between volumes (finished, the next one) at the book's end and before its start. */
  comicBetween: boolean;
  /** The colour behind the pages: black, grey, white, or chosen from the page's border (white or dark). */
  comicBackground: 'black' | 'grey' | 'white' | 'auto';
  /** Wide pages (wider than tall), one page per screen: shown as two halves in reading order («Split», the order
   *  reversed with «Invert»), or turned a quarter to fill the height (split wins when both are on). The same four
   *  for the long strip (the halves stacked). */
  comicSplit: boolean; comicSplitInvert: boolean; comicRotate: boolean; comicRotateInvert: boolean;
  comicSplitStrip: boolean; comicSplitInvertStrip: boolean; comicRotateStrip: boolean; comicRotateInvertStrip: boolean;
  /** Two pages side by side (one page per screen only): never, always, or when the viewport is wider than tall. */
  comicDual: 'never' | 'always' | 'wide';
  /** Border trimming (white or black borders), one page per screen and in the strip. */
  comicCrop: boolean; comicCropStrip: boolean;
  /** A long press (a right click on a computer) on a page opens its menu. */
  comicLongPress: boolean;
  /** The long strip: room left and right of the pages (percent of the width), and no zooming out below the width. */
  comicStripPadding: number; comicStripNoZoomOut: boolean;
  /** Colour: custom brightness (−75…100), a colour filter (R G B A 0–255, a blend mode), greyscale, inverted colours. */
  comicBrightOn: boolean; comicBrightness: number;
  comicTintOn: boolean; comicTintR: number; comicTintG: number; comicTintB: number; comicTintA: number;
  comicTintBlend: 'normal' | 'multiply' | 'screen' | 'overlay' | 'lighten' | 'darken';
  comicGrey: boolean; comicInvertColours: boolean;
  /** For one version: comics open as before, as one scroll of pictures. */
  comicOldWay: boolean;
}

export const DEFAULTS: VisualSettings = {
  theme: 'grey',
  nightSchedule: false,
  nightFrom: '22:00',
  nightTo: '06:30',
  nightTheme: 'dark',
  eyeRestMinutes: 0,
  latinFont: 'literata',
  arabicFont: 'uthman',
  cjkFont: 'system',
  headingsFont: false,
  fontSize: 19,
  lineHeight: 1.7, fontWeight: 400, doubleBackExit: true, searchEngine: 'duckduckgo',
  paragraphSpacing: 0.9,
  textWidth: 720,
  margin: 22,
  align: 'smart',
  publisherStyles: false,
  dimImages: true,
  hyphenate: true,
  chapterTitles: 'center',
  hideChapterWord: false,
  bookSizes: true,
  firstLetter: 'bold',
  wordSpacing: 0,
  letterSpacing: 0,
  pdfInvert: false,
  pdfPinchZoom: true,
  pdfAutoCrop: false,
  pdfBar: 'auto',
  pdfBarSide: 'right',
  pdfBarRow: 'bottom',
  pdfPageNumbers: true,
  pdfNoteStyle: 'badge',
  autoScrollSpeed: 40,
  customBg: '#1b2430',
  customFg: '#e4e9f0',
  texture: 'none',
  textureOpacity: 0.5,
  bgImage: false,
  bgImageOpacity: 0.35,
  bgBlur: 0,
  bgShade: 0,
  bgSaturate: 1,
  bgPosition: 'center',
  bgFit: 'cover',
  warmth: 0,
  dimOverlay: 0,
  uiMode: 'page',
  accent: 'graphite',
  accentCustom: '#7fb8ff',
  orientation: 'auto',
  highlightColor: 'amber',
  fgOverride: '',
  linkOverride: '',
  selOverride: '',
  myThemes: [],
  myTheme: '',
  indent: 0,
  dropCap: false,
  bookFormat: true,
  customCss: '',
  smartTypography: false,
  focusMode: false,
  readingRuler: false,
  vocabSave: true,
  bgOverride: '',
  readingMode: 'chapters',
  hideSystemBars: true,
  libraryView: 'cards',
  groupSeries: true,
  deviceShelf: true,
  autoUpdateCheck: true,
  updateChannel: 'stable',
  updateEvery: 'launch',
  updateAutoDownload: true, updateInstaller: 'kurokawa',
  jobNotify: true,
  tapToTurn: true,
  pictureZoom: true,
  showStatusLine: false,
  tapZones: DEFAULT_TAP_ZONES,
  turnAnimation: 'none',
  showTimeLeft: true,
  statusItems: DEFAULT_STATUS_ITEMS,
  statusImmersive: true,
  importButton: 'chips',
  appName: 'auto',
  importMode: 'link',
  translator: 'builtin',
  snapStyle: 'plain',
  snapWatermark: false, snapBookFormat: false, snapReading: true, snapQuote: false, justifyGap: 'medium',
  pdfSnapKind: 'page',
  pdfSnapCut: 'column',
  pdfSnapCaption: true,
  invertLineArt: false,
  snapFolder: 'Screenshots',
  formatFilter: [],
  shelves: [],
  showProgress: true,
  showDone: true,
  doneMark: 'beside',
  statusFilter: [],
  languageFilter: [],
  readingGoalMinutes: 0,
  yearGoalBooks: 0,
  calendar: 'gregory',
  darkTone: 'dim',
  uiStyle: 'classic',
  glassBlur: 'auto',
  pageFollowsStyle: false,
  arDigits: 'western',
  sizeUnits: 'latin',
  bookPage: 'chaptered',
  anilistEnabled: false,
  anilistClientId: '',
  incognito: false,
  anilistAutoProgress: false,
  keepAwake: true,
  edgeBrightness: false,
  brightnessMode: 'device',
  pinchText: true,
  speechRate: 1,
  speechScope: 'chapter',
  speechVoice: '',
  openLastOnLaunch: false,
  coverSize: 'medium',
  gridColumns: 0,
  cardLook: 'comfortable',
  showQuote: true,
  aiProvider: 'gemini',
  localEngine: 'device',
  localModel: '',
  localServer: '',
  localServerModel: '',
  localTranslateModel: '',
  aiKey: '',
  aiModel: '',
  aiBaseUrl: '',
  aiPrompt: '',
  aiPromptPrefill: true,
  aiTarget: 'ar',
  aiTask: 'translate',
  furigana: true,
  autoReadings: false,
  aiTtsModel: '',
  aiVoice: '',
  speechEngine: 'system',
  kittenModel: '',
  kittenVoice: 'leo',
  kittenSpeed: 1,
  readerToolbar: ['toc', 'search', 'images', 'bookmark', 'sep', 'type', 'more'],
  readerButtons: DEFAULT_FLOW_BUTTONS.map((x) => ({ ...x })),
  pdfButtons: DEFAULT_PDF_BUTTONS.map((x) => ({ ...x })),
  toolbarAt: 'auto',
  toolbarLook: 'pill',
  pdfBarLook: 'pill',
  systemFonts: [],
  shortcuts: {},
  syncProvider: 'none',
  syncAuto: true,
  syncDropboxKey: '',
  syncDropboxRefresh: '',
  syncWebdavUrl: '',
  syncWebdavUser: '',
  syncWebdavPass: '',
  syncFolder: '',
  syncLastAt: 0,
  highlightPalette: { amber: '#e5c56b', rose: '#e58a8a', mint: '#7fcfa5', sky: '#7fb4e5', violet: '#b9a3e8' },
  volumeKeys: false,
  volumeSwap: false,
  backTwiceLeave: false,
  edgeGuard: false,
  swipeTurn: true,
  swipeSensitivity: 'normal',
  comicMode: 2, comicTransitions: true, comicScale: 'fit', comicZoomStart: 'auto', comicNavPan: true, comicLandscapeZoom: true, comicStripZoom: true,
  comicZonesPaged: 0, comicZonesStrip: 0, comicZonesPagedWas: 0, comicZonesStripWas: 0, comicInvertPaged: 'none', comicInvertStrip: 'none', comicPageNumber: true, comicBetween: true, comicBackground: 'black', comicOldWay: false,
  comicSplit: false, comicSplitInvert: false, comicRotate: false, comicRotateInvert: false, comicSplitStrip: false, comicSplitInvertStrip: false, comicRotateStrip: false, comicRotateInvertStrip: false,
  comicDual: 'never', comicCrop: false, comicCropStrip: false, comicLongPress: true, comicStripPadding: 0, comicStripNoZoomOut: false,
  comicBrightOn: false, comicBrightness: 0, comicTintOn: false, comicTintR: 0, comicTintG: 0, comicTintB: 0, comicTintA: 0, comicTintBlend: 'normal', comicGrey: false, comicInvertColours: false,
  titleBarKind: 'own',
  titleBarClear: false,
  titleBarName: true,
};

const KEY = 'kr.visual';
const listeners = new Set<(s: VisualSettings) => void>();
let current: VisualSettings = load();

function load(): VisualSettings {
  try {
    const raw = localStorage.getItem(KEY);
    const s: VisualSettings = raw ? { ...DEFAULTS, ...buttonsMigrated(barItemsMigrated(JSON.parse(raw) as Partial<VisualSettings>)) } : { ...DEFAULTS };
    if (s.arabicFont === 'mohanad') s.arabicFont = 'uthman';
    // 0.18: the add-books button moved from the top bar to the folder row (sync took its place).
    if (s.importButton === 'top' && !localStorage.getItem('kr.importMigrated')) { s.importButton = 'chips'; localStorage.setItem('kr.importMigrated', '1'); }
    // 0.32: two-finger zoom in PDFs is on for everyone (it was off by default before).
    if (!localStorage.getItem('kr.pinchMigrated')) { s.pdfPinchZoom = true; localStorage.setItem('kr.pinchMigrated', '1'); localStorage.setItem(KEY, JSON.stringify(s)); }
    // 0.61.1: hyphenation is on by default. It was off by default and the whole settings object is stored at every change,
    // so a «false» left by the old default cannot be told from one chosen: it is turned on once for everyone; turned off
    // again after that, it stays off.
    if (!localStorage.getItem('kr.hyphenMigrated')) { s.hyphenate = true; localStorage.setItem('kr.hyphenMigrated', '1'); if (raw) localStorage.setItem(KEY, JSON.stringify(s)); }
    // 0.61.2: book formatting is on by default. It was off by default and the whole settings object is stored at every
    // change, so a «false» left by the old default cannot be told from one chosen: it is turned on once for everyone;
    // turned off again after that, it stays off. (A book with a «bookFormat» of its own keeps it.)
    if (!localStorage.getItem('kr.bookFormatMigrated')) { s.bookFormat = true; localStorage.setItem('kr.bookFormatMigrated', '1'); if (raw) localStorage.setItem(KEY, JSON.stringify(s)); }
    // 0.64: alignment is no longer forced by book formatting; what it justified (and «Justified») is «Smart justify».
    if (!localStorage.getItem('kr.alignMigrated')) { if (s.bookFormat || s.align === 'justify') s.align = 'smart'; localStorage.setItem('kr.alignMigrated', '1'); if (raw) localStorage.setItem(KEY, JSON.stringify(s)); }
    // After 0.64.2: Arabic digits 0–9 by default (the owner's rule: ٠–٩ only when chosen). «auto» (١٢٣ in prose) was the old
    // default and the whole settings object is stored at every change, so it cannot be told from one chosen: it becomes
    // 0–9 once for everyone; chosen again after that, it stays. A choice of ١٢٣ throughout is kept.
    if (!localStorage.getItem('kr.digitsMigrated')) { if (s.arDigits === 'auto') s.arDigits = 'western'; localStorage.setItem('kr.digitsMigrated', '1'); if (raw) localStorage.setItem(KEY, JSON.stringify(s)); }
    // 0.59.8: the dots and polka textures are gone; a page that had one is plain again.
    if (!['none', 'paper', 'linen', 'parchment'].includes(s.texture as string)) s.texture = 'none';
    // 0.61.1: the edge guard is off by default; 0.61.0 stored the old default (on) with every other setting, so it is
    // turned off once for everyone, and kept as the reader sets it from then on.
    if (!localStorage.getItem('kr.edgeGuardOff')) { localStorage.setItem('kr.edgeGuardOff', '1'); if (s.edgeGuard) { s.edgeGuard = false; const kept = localStorage.getItem(KEY); if (kept) localStorage.setItem(KEY, JSON.stringify({ ...JSON.parse(kept), edgeGuard: false })); } }
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

export function getSettings(): VisualSettings {
  return current;
}

// Settings for one book: while a book with its own settings is open, what the reader sees is the global
// settings with that book's changes on top, and every change made goes to the book alone — a Qur'an with
// its own face and size, a novel in another, the library untouched.
const BOOK_KEY = 'kr.bookVisual';
let activeBook: string | null = null;
let globals: VisualSettings = current;
let bookOverrides: Record<string, Partial<VisualSettings>> | null = null;
/** Settings that are the app's whatever book is open: the AI service and its key, sync and its sign-in, updates,
 *  the library's look and filters, tracking, the interface's language-wide habits. A book's own settings are
 *  about how that book is read (its face, size, theme, layout…); these are never kept with one. */
const GLOBAL_ONLY = new Set<string>([
  // AI services and voices downloaded
  'aiProvider', 'aiGlossPrompt', 'aiVolGlossary', 'aiGatherNames', 'aiAutoStart', 'aiAutoGather', 'aiCustomApis', 'aiCustomId', 'localEngine', 'localModel', 'localServer', 'localServerModel', 'localTranslateModel', 'aiKey', 'aiModel', 'aiBaseUrl', 'aiTtsModel', 'kittenModel',
  // sync, accounts, tracking
  'syncProvider', 'syncAuto', 'syncDropboxKey', 'syncDropboxRefresh', 'syncWebdavUrl', 'syncWebdavUser', 'syncWebdavPass', 'syncFolder', 'syncLastAt',
  'anilistEnabled', 'anilistClientId', 'anilistAutoProgress', 'incognito',
  // updates, jobs, the app on the device
  'autoUpdateCheck', 'updateChannel', 'updateEvery', 'updateAutoDownload', 'updateInstaller', 'jobNotify', 'appName', 'importMode', 'importButton', 'openLastOnLaunch', 'bookPage',
  // the computer's window
  'titleBarKind', 'titleBarClear', 'titleBarName',
  // the device's keys and gestures while reading
  'volumeKeys', 'volumeSwap', 'backTwiceLeave', 'edgeGuard', 'swipeTurn', 'swipeSensitivity',
  // the library
  'uiStyle', 'glassBlur', 'pageFollowsStyle', 'libraryView', 'groupSeries', 'deviceShelf', 'formatFilter', 'shelves', 'showProgress', 'showDone', 'doneMark', 'statusFilter', 'languageFilter', 'coverSize', 'gridColumns', 'cardLook', 'showQuote', 'readingGoalMinutes', 'yearGoalBooks',
  // lists the reader builds up for every book
  'myThemes', 'systemFonts', 'shortcuts', 'snapFolder',
]);
/** Whether a setting is the app's alone (never one book's). */
export const isGlobalOnly = (k: string): boolean => GLOBAL_ONLY.has(k) || /(?:Key|Token|Secret|Pass|Password|Refresh)$/.test(k);
/** A book's settings without the app's own. */
const bookPart = (v: Partial<VisualSettings>): Partial<VisualSettings> => { const o = { ...v } as Record<string, unknown>; for (const k of Object.keys(o)) if (isGlobalOnly(k)) delete o[k]; return o as Partial<VisualSettings>; };
const overrides = (): Record<string, Partial<VisualSettings>> => {
  if (!bookOverrides) {
    try { bookOverrides = JSON.parse(localStorage.getItem(BOOK_KEY) ?? '{}') as Record<string, Partial<VisualSettings>>; } catch { bookOverrides = {}; }
    if (!bookOverrides || typeof bookOverrides !== 'object') bookOverrides = {};
    // (A book's own «minutes left» switched off before the reading bar's items: the bar of the app, without them.)
    for (const [id, v] of Object.entries(bookOverrides)) if (v && typeof v === 'object' && !('statusItems' in v) && v.showTimeLeft === false) bookOverrides[id] = barItemsMigrated(v, globals.statusItems);
    // (A book's own toolbar buttons from before they could be placed: the same buttons, placed — src/readbuttons.ts.)
    for (const [id, v] of Object.entries(bookOverrides)) if (v && typeof v === 'object') bookOverrides[id] = buttonsMigrated(v);
    // (Kept in a book's overrides by an older version — a key typed with a book open —: taken out of them; where
    // the app has no value of its own yet the book's is moved to the app, so nothing typed is lost. Values are
    // never printed.)
    let moved = false, cleaned = false;
    for (const v of Object.values(bookOverrides)) {
      if (!v || typeof v !== 'object') continue;
      for (const k of Object.keys(v)) {
        if (!isGlobalOnly(k)) continue;
        const val = (v as Record<string, unknown>)[k]; const g = globals as unknown as Record<string, unknown>;
        const unset = JSON.stringify(g[k]) === JSON.stringify((DEFAULTS as unknown as Record<string, unknown>)[k]);
        // (The custom services: the book's that the app lacks added to the app's list.)
        if (k === 'aiCustomApis' && Array.isArray(val)) { const mine = (Array.isArray(g[k]) ? g[k] : []) as { id: string }[]; const add = (val as { id: string }[]).filter((a) => a && a.id && !mine.some((x) => x.id === a.id)); if (add.length) { globals = { ...globals, aiCustomApis: [...mine, ...add] as VisualSettings['aiCustomApis'] }; moved = true; } }
        else if (unset && JSON.stringify(val) !== JSON.stringify(g[k])) { globals = { ...globals, [k]: val }; moved = true; }
        delete (v as Record<string, unknown>)[k]; cleaned = true;
      }
    }
    if (moved) { try { localStorage.setItem(KEY, JSON.stringify(globals)); } catch { /* full */ } if (!activeBook) current = globals; }
    if (cleaned) { try { localStorage.setItem(BOOK_KEY, JSON.stringify(bookOverrides)); } catch { /* full */ } }
  }
  return bookOverrides;
};
const saveOverrides = () => { try { localStorage.setItem(BOOK_KEY, JSON.stringify(overrides())); } catch { /* full */ } };
const merged = (): VisualSettings => (activeBook && overrides()[activeBook] ? { ...globals, ...overrides()[activeBook] } : globals);

/** The book now open (null in the library): its own settings, if it has any, come into force. */
export function setActiveBook(id: string | null): void {
  if (id === activeBook) return;
  activeBook = id; current = merged();
  undoWatcher?.book(id);
  listeners.forEach((fn) => fn(current));
}
export const activeBookId = (): string | null => activeBook;
/** Whether the open book keeps settings of its own. */
export const bookScoped = (): boolean => !!activeBook && !!overrides()[activeBook];
/** Give the open book settings of its own (starting from the global ones), or take them away. */
export function setBookScoped(on: boolean): void {
  if (!activeBook) return;
  const was = undoWatcher ? beforeChange(activeBook, []) : null;
  if (on) overrides()[activeBook] = overrides()[activeBook] ?? {}; else delete overrides()[activeBook];
  saveOverrides(); current = merged();
  if (was) afterChange(was);
  listeners.forEach((fn) => fn(current));
}
/** Settings written for the open book alone, whatever its switch says (it has settings of its own from then on), and for
 *  every book — the open one's own value of them let go. (Each one step for Undo: src/fontfind's «This book / All books».) */
export function updateForBook(patch: Partial<VisualSettings>): VisualSettings {
  if (!activeBook) return updateSettings(patch);
  const was = undoWatcher ? beforeChange(activeBook, []) : null;
  overrides()[activeBook] = { ...(overrides()[activeBook] ?? {}), ...bookPart(patch) }; saveOverrides(); current = merged();
  if (was) afterChange(was);
  listeners.forEach((fn) => fn(current));
  return current;
}
export function updateForAll(patch: Partial<VisualSettings>): VisualSettings {
  const own = activeBook && overrides()[activeBook] ? activeBook : null; if (!own) return updateSettings(patch);
  const was = undoWatcher ? beforeChange(own, Object.keys(patch)) : null;
  const o = { ...overrides()[own] } as Record<string, unknown>; for (const k of Object.keys(patch)) delete o[k]; overrides()[own] = o as Partial<VisualSettings>; saveOverrides();
  globals = { ...globals, ...patch }; localStorage.setItem(KEY, JSON.stringify(globals)); current = merged();
  if (was) afterChange(was);
  listeners.forEach((fn) => fn(current));
  return current;
}
/** The library's own settings (not a book's on top of them): what a backup keeps. */
export const globalSettings = (): VisualSettings => globals;
/** Every book's own settings (a copy), and one book's set (a backup's, restored). */
export const allBookSettings = (): Record<string, Partial<VisualSettings>> => JSON.parse(JSON.stringify(overrides())) as Record<string, Partial<VisualSettings>>;
export function setBookSettings(id: string, v: Partial<VisualSettings>): void { overrides()[id] = bookPart(buttonsMigrated(barItemsMigrated(v, globals.statusItems))); saveOverrides(); if (id === activeBook) { current = merged(); listeners.forEach((fn) => fn(current)); } }
/** Drop the settings kept for books no longer in the library. */
export function forgetBookSettings(ids: string[]): void { for (const id of ids) delete overrides()[id]; saveOverrides(); }

export function updateSettings(patch: Partial<VisualSettings>): VisualSettings {
  // (With a book of its own settings open, what is about reading it goes to the book; the app's own settings —
  // the AI key, sync, the library — to the app, always.)
  const scoped = !!activeBook && !!overrides()[activeBook];
  const toBook = scoped ? bookPart(patch) : {};
  const toApp = scoped ? Object.fromEntries(Object.entries(patch).filter(([k]) => isGlobalOnly(k))) as Partial<VisualSettings> : patch;
  const was = undoWatcher ? beforeChange(scoped ? activeBook : null, Object.keys(toApp)) : null;
  if (scoped && Object.keys(toBook).length) { overrides()[activeBook!] = { ...overrides()[activeBook!], ...toBook }; saveOverrides(); }
  if (Object.keys(toApp).length || !scoped) {
    globals = { ...globals, ...toApp };
    localStorage.setItem(KEY, JSON.stringify(globals));
  }
  current = merged();
  if (was) afterChange(was);
  listeners.forEach((fn) => fn(current));
  return current;
}

/* ---------- Undo (src/ui/optionsundo.ts): every change told to one watcher, with what it replaced ---------- */
/** One change, as stored: the book's own settings whole (null: it had none), and the app's keys written. */
export interface SettingsChange {
  book: string | null; bookBefore: Partial<VisualSettings> | null; bookAfter: Partial<VisualSettings> | null;
  appBefore: Record<string, unknown>; appAfter: Record<string, unknown>;
  /** What the reader saw before (the merged settings). */
  seen: VisualSettings;
  /** The background picture replaced (setBgImage): the one before and after (null: none). */
  file?: { before: Blob | null; after: Blob | null };
}
/** (setBgImage: the picture replaced, joined to its bgImage change.) */
let pendingFile: SettingsChange['file'] | null = null;
let undoWatcher: { change(c: SettingsChange): void; book(id: string | null): void } | null = null;
export function watchSettings(w: typeof undoWatcher): void { undoWatcher = w; }
const copyOf = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
function beforeChange(book: string | null, appKeys: string[]): SettingsChange {
  const g = globals as unknown as Record<string, unknown>;
  return { book, bookBefore: book ? copyOf(overrides()[book] ?? null) : null, bookAfter: null, appBefore: Object.fromEntries(appKeys.map((k) => [k, copyOf(g[k])])), appAfter: {}, seen: current };
}
function afterChange(c: SettingsChange): void {
  const g = globals as unknown as Record<string, unknown>;
  if (c.book) c.bookAfter = copyOf(overrides()[c.book] ?? null);
  for (const k of Object.keys(c.appBefore)) c.appAfter[k] = copyOf(g[k]);
  if (pendingFile) c.file = pendingFile;
  const same = !c.file && JSON.stringify([c.bookBefore, c.appBefore]) === JSON.stringify([c.bookAfter, c.appAfter]);
  if (!same) undoWatcher?.change(c);
}
/** A change put back as it was (`before`) or done again (`after`) — where it was stored, whatever book is open now. */
export function putSettingsBack(c: SettingsChange, which: 'before' | 'after'): void {
  if (c.book) { const v = which === 'before' ? c.bookBefore : c.bookAfter; if (v) overrides()[c.book] = copyOf(v); else delete overrides()[c.book]; saveOverrides(); }
  const app = which === 'before' ? c.appBefore : c.appAfter;
  if (Object.keys(app).length) { const next = { ...globals } as unknown as Record<string, unknown>; for (const [k, v] of Object.entries(app)) { if (v === undefined) delete next[k]; else next[k] = copyOf(v); } globals = next as unknown as VisualSettings; localStorage.setItem(KEY, JSON.stringify(globals)); }
  current = merged();
  listeners.forEach((fn) => fn(current));
}
/** The background picture stored as it was (an undo): no setting written. */
export async function putBgFile(blob: Blob | null): Promise<void> {
  const { db } = await import('./db');
  if (bgImageUrl) { URL.revokeObjectURL(bgImageUrl); bgImageUrl = null; }
  if (blob) await db.putFile('bg-image', blob); else await db.deleteFile('bg-image');
  listeners.forEach((fn) => fn(current));
}
/** Every setting as stored — the app's and each book's own —, to be put back whole (a backup's restore undone). */
export interface SettingsSnapshot { globals: VisualSettings; books: Record<string, Partial<VisualSettings>> }
export const settingsSnapshot = (): SettingsSnapshot => ({ globals: copyOf(globals), books: allBookSettings() });
export function putSettingsSnapshot(s: SettingsSnapshot): void {
  globals = copyOf(s.globals); localStorage.setItem(KEY, JSON.stringify(globals));
  bookOverrides = copyOf(s.books); saveOverrides();
  current = merged(); listeners.forEach((fn) => fn(current));
}
export async function bgFile(): Promise<Blob | null> { const { db } = await import('./db'); return (await db.getFile('bg-image')) ?? null; }

/** The reading options back to their factory values (the app's own — the AI key, sync, the library — left as they
 *  are: the reading options' «Reset» is not a sign-out). */
export function resetSettings(): VisualSettings {
  return updateSettings(bookPart({ ...DEFAULTS }));
}

/** The factory value of one setting. */
export function defaultOf<K extends keyof VisualSettings>(key: K): VisualSettings[K] { return DEFAULTS[key]; }
/** True when the setting still has its factory value. */
export function isDefault(key: keyof VisualSettings, s: VisualSettings = current): boolean { return JSON.stringify(s[key]) === JSON.stringify(DEFAULTS[key]); }
/** Put one setting back to its factory value. */
export function resetSetting(...keys: (keyof VisualSettings)[]): VisualSettings {
  const patch: Partial<VisualSettings> = {};
  for (const k of keys) (patch as Record<string, unknown>)[k] = DEFAULTS[k];
  return updateSettings(patch);
}

export function onSettingsChange(fn: (s: VisualSettings) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** «Classic»'s stack (also its button's face in the options). */
export const CLASSIC = "'Book Antiqua', 'Palatino Linotype', Palatino, 'TeX Gyre Pagella', serif";
const LATIN: Record<string, string> = {
  merriweather: "'Merriweather'",
  termes: "'TeX Gyre Termes'",
  lora: "'Lora'",
  literata: "'Literata'",
  garamond: "'EB Garamond'",
  crimson: "'Crimson Pro'",
  gelasio: "'Gelasio'",
  vollkorn: "'Vollkorn'",
  bitter: "'Bitter'",
  sourceserif: "'Source Serif'",
  atkinson: "'Atkinson Hyperlegible'",
  inter: "'Inter'",
  // (Harbor's «Classic»: the system's Book Antiqua or Palatino, else TeX Gyre Pagella when it was downloaded — an
  // optional font, fontextras.ts —, else the serif. Nothing is fetched by choosing it.)
  classic: CLASSIC,
  serif: 'Georgia, "Times New Roman", serif',
  sans: 'system-ui, -apple-system, "Segoe UI", sans-serif',
  publisher: 'inherit',
};
const ARABIC: Record<string, string> = {
  uthman: "'Uthman TN1'",
  sultan: "'Sultan'",
  naskh: "'Noto Naskh Arabic'",
  publisher: 'inherit',
};
const CJK: Record<string, string> = {
  system: 'inherit',
  mincho: "'Noto Serif CJK JP', 'Noto Serif JP', 'Noto Serif SC', 'Noto Serif KR', 'Hiragino Mincho ProN', 'Yu Mincho', 'MS Mincho', 'Songti SC', 'SimSun', 'Apple Myungjo', 'Batang', serif",
  gothic: "'Noto Sans CJK JP', 'Noto Sans JP', 'Noto Sans SC', 'Noto Sans KR', 'Hiragino Sans', 'Yu Gothic', 'Meiryo', 'PingFang SC', 'Microsoft YaHei', 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif",
  publisher: 'inherit',
};

/** The CSS family of a font as the lists name it (`lora`, `custom:<id>`, …); `inherit`: the book's own, or one no longer here. */
export const fontNamed = (script: 'latin' | 'arabic' | 'cjk', value: string): string => familyFor(value, { latin: LATIN, arabic: ARABIC, cjk: CJK }[script]);

let bgImageUrl: string | null = null;
/** Object URL for the stored background picture (loaded lazily from IndexedDB). */
export async function loadBgImage(): Promise<string | null> {
  if (bgImageUrl) return bgImageUrl;
  const { db } = await import('./db');
  const blob = await db.getFile('bg-image');
  if (!blob) return null;
  bgImageUrl = URL.createObjectURL(blob);
  return bgImageUrl;
}
export async function setBgImage(blob: Blob | null): Promise<void> {
  const { db } = await import('./db');
  const old = undoWatcher ? (await db.getFile('bg-image')) ?? null : null;
  if (bgImageUrl) { URL.revokeObjectURL(bgImageUrl); bgImageUrl = null; }
  if (blob) await db.putFile('bg-image', blob); else await db.deleteFile('bg-image');
  if (undoWatcher) pendingFile = { before: old, after: blob };
  updateSettings({ bgImage: !!blob });
  pendingFile = null;
}

/** Is a hex colour light? Used to flip the interface chrome. */
export function isLightColor(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return false;
  const n = parseInt(m[1], 16);
  const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 > 0.55;
}

/** Which chrome the page would call for (light reading themes → light chrome). */
const LIGHT_THEMES: Theme[] = ['sepia', 'moon', 'paper', 'light', 'mintpaper', 'rosepaper', 'sand', 'lavender', 'sky', 'solarlight', 'cream', 'peach'];
/** The theme in force now: the night theme in the night hours when that is set, else the chosen one. */
export function themeNow(s: VisualSettings = current): Theme {
  if (!s.nightSchedule) return s.theme;
  const mins = (t: string) => { const [h, m] = t.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
  const d = new Date(); const now = d.getHours() * 60 + d.getMinutes(); const a = mins(s.nightFrom), b = mins(s.nightTo);
  const night = a <= b ? now >= a && now < b : now >= a || now < b;
  return night ? s.nightTheme : s.theme;
}
// (The clock moves: at each minute the night may begin or end.)
let lastThemeNow: string | null = null;
if (typeof window !== 'undefined') window.setInterval(() => { if (!current.nightSchedule) return; const t = themeNow(); if (t !== lastThemeNow) { lastThemeNow = t; listeners.forEach((fn) => fn(current)); } }, 30_000);

export function pageIsLight(s: VisualSettings = current): boolean {
  if (s.bgOverride) return isLightColor(s.bgOverride);
  const theme = themeNow(s);
  return LIGHT_THEMES.includes(theme) || (theme === 'custom' && isLightColor(s.customBg));
}

const mql = typeof matchMedia === 'function' ? matchMedia('(prefers-color-scheme: light)') : null;
mql?.addEventListener?.('change', () => applyChrome());

// (An interface style other than Classic: its code and CSS fetched the first time it is in force — src/readertheme/.)
let styleMod: typeof import('./readertheme/index') | null = null;
/** Interface mode (system / light / dark / follow the page) and accent colour. */
export function applyChrome(s: VisualSettings = current): void {
  const f = styleMod?.forced(s);
  const light = f !== undefined ? f : s.uiMode === 'light' ? true : s.uiMode === 'dark' ? false : s.uiMode === 'page' ? pageIsLight(s) : !!mql?.matches;
  const html = document.documentElement;
  html.dataset.ui = light ? 'light' : 'dark';
  html.dataset.dark = s.darkTone;
  html.dataset.accent = s.accent;
  for (const [k, v] of Object.entries(s.highlightPalette ?? {})) html.style.setProperty(`--hl-${k}`, v);
  html.style.setProperty('--cover-min', s.coverSize === 'small' ? '104px' : s.coverSize === 'large' ? '176px' : '136px');
  if (s.gridColumns > 0) html.style.setProperty('--lib-cols', String(s.gridColumns)); else html.style.removeProperty('--lib-cols');
  html.dataset.cardLook = s.cardLook;
  if (s.accent === 'custom') applyCustomAccent(html, s.accentCustom, light);
  else ['--md-primary', '--md-on-primary', '--md-primary-container', '--md-on-primary-container', '--md-secondary-container', '--md-on-secondary-container', '--md-tertiary-container', '--md-on-tertiary-container'].forEach((v) => html.style.removeProperty(v));
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', light ? '#f7f8fa' : s.darkTone === 'black' ? '#000000' : s.darkTone === 'grey' ? '#1c1b1f' : '#121314');
  if (styleMod) styleMod.applyStyle(s, light); else if (s.uiStyle !== 'classic') void import('./readertheme/index').then((m) => { styleMod = m; applyChrome(); });
}

function hexToHsl(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const n = m ? parseInt(m[1], 16) : 0x7fb8ff;
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0; const l = (max + min) / 2; const d = max - min;
  const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  if (d) { if (max === r) h = ((g - b) / d) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, sat * 100, l * 100];
}

/** Derive the M3 colour roles from one accent hue. */
function applyCustomAccent(html: HTMLElement, hex: string, light: boolean): void {
  const [h, sRaw] = hexToHsl(hex);
  const s = Math.min(90, Math.max(25, sRaw));
  const set = (k: string, v: string) => html.style.setProperty(k, v);
  if (light) {
    set('--md-primary', `hsl(${h} ${s}% 34%)`); set('--md-on-primary', '#fff');
    set('--md-primary-container', `hsl(${h} ${s}% 88%)`); set('--md-on-primary-container', `hsl(${h} ${s}% 12%)`);
    set('--md-secondary-container', `hsl(${h} ${Math.round(s * .5)}% 90%)`); set('--md-on-secondary-container', `hsl(${h} ${Math.round(s * .5)}% 15%)`);
    set('--md-tertiary-container', `hsl(${(h + 60) % 360} ${Math.round(s * .6)}% 86%)`); set('--md-on-tertiary-container', `hsl(${(h + 60) % 360} ${Math.round(s * .6)}% 14%)`);
  } else {
    set('--md-primary', `hsl(${h} ${s}% 74%)`); set('--md-on-primary', `hsl(${h} ${s}% 14%)`);
    set('--md-primary-container', `hsl(${h} ${Math.round(s * .7)}% 28%)`); set('--md-on-primary-container', `hsl(${h} ${s}% 90%)`);
    set('--md-secondary-container', `hsl(${h} ${Math.round(s * .35)}% 24%)`); set('--md-on-secondary-container', `hsl(${h} ${Math.round(s * .4)}% 88%)`);
    set('--md-tertiary-container', `hsl(${(h + 60) % 360} ${Math.round(s * .4)}% 26%)`); set('--md-on-tertiary-container', `hsl(${(h + 60) % 360} ${Math.round(s * .5)}% 88%)`);
  }
}

/** Lock or release the screen orientation (Capacitor plugin when present, Web API otherwise). */
export async function applyOrientation(s: VisualSettings = current): Promise<void> {
  // (A computer's screen does not turn: an orientation synced from the phone is left alone there. src/platform.ts.)
  if (!onPhone()) return;
  const cap = (window as unknown as { Capacitor?: { Plugins?: { ScreenOrientation?: { lock(o: { orientation: string }): Promise<void>; unlock(): Promise<void> } } } }).Capacitor;
  const plugin = cap?.Plugins?.ScreenOrientation;
  try {
    if (plugin) { if (s.orientation === 'auto') await plugin.unlock(); else await plugin.lock({ orientation: s.orientation }); return; }
    const so = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void>; unlock?: () => void };
    if (s.orientation === 'auto') so.unlock?.(); else await so.lock?.(s.orientation);
  } catch { /* not permitted outside fullscreen / unsupported — silently ignore */ }
}

/** A font tried on the open page before it is kept (src/fontfind/trial.ts), by the script it is tried for: drawn in place of
 *  the chosen one, never stored. */
export type FontTrial = { latin?: string; arabic?: string; cjk?: string };
let trial: FontTrial = {};
export const fontTrial = (): FontTrial => trial;
export function tryFonts(f: FontTrial): void { trial = f; listeners.forEach((fn) => fn(current)); }
// (A font of the reader's own that came into the page after the text was laid out: laid out again — only when the text is
// set in it: a folder of fonts taken over lays the open book out not once per font.)
onFontsChange((ids) => { if (ids.some((id) => [current.latinFont, current.arabicFont, current.cjkFont].includes(`custom:${id}`))) listeners.forEach((fn) => fn(current)); });

/** Write the settings onto a reader root element as CSS variables. */
/** A reading font the slim package left out: fetched and registered the first time it is chosen (said when it
 *  cannot be, offline). */
export function warmFonts(s: VisualSettings = current): void {
  const fam = LATIN[s.latinFont]; if (!fam || /^(serif|sans|publisher|classic)$/.test(s.latinFont)) return;
  void ensureFont(fam).then((ok) => { if (!ok) window.dispatchEvent(new CustomEvent('kr:font-missing', { detail: fam })); });
}
/** «Largest word gap»: [how much narrower a space in justified text is (em), the widest stretch beyond a space (em)].
 *  «Medium» sets the words a little closer; «Tight» closer still, and a paragraph ragged sooner; «Loose» leaves spaces as
 *  they are and lets a line stretch further before it is set ragged. (No closer than 0.06: a face's space is a fifth to a
 *  quarter of an em, and the words of a line that is not stretched would run together.) */
const JUSTIFY_GAP: Record<VisualSettings['justifyGap'], [number, number]> = { tight: [-0.06, 0.5], medium: [-0.04, 0.7], loose: [0, 1] };
export function applySettings(root: HTMLElement, s: VisualSettings = current): void {
  root.dataset.theme = themeNow(s);
  root.dataset.dimImages = String(s.dimImages);
  root.dataset.invertLineart = String(s.invertLineArt);
  root.dataset.texture = s.texture;
  root.dataset.furigana = String(s.furigana);
  root.dataset.dark = String(!pageIsLight(s));
  if (s.fgOverride) root.style.setProperty('--r-fg-override', s.fgOverride); else root.style.removeProperty('--r-fg-override');
  if (s.bgOverride) root.style.setProperty('--r-bg-override', s.bgOverride); else root.style.removeProperty('--r-bg-override');
  root.classList.toggle('has-fg-override', !!s.fgOverride);
  root.classList.toggle('has-bg-override', !!s.bgOverride);
  if (s.linkOverride) root.style.setProperty('--r-link-override', s.linkOverride); else root.style.removeProperty('--r-link-override');
  root.classList.toggle('has-link-override', !!s.linkOverride);
  if (s.selOverride) root.style.setProperty('--r-sel', s.selOverride); else root.style.removeProperty('--r-sel');
  root.style.setProperty('--r-indent', s.bookFormat ? `${s.indent || 2}em` : s.indent ? `${s.indent}em` : '0');
  root.style.setProperty('--r-indent-own', s.indent ? `${s.indent}em` : '0');  // (Japanese, Chinese and Korean text keep the reader's own indent under book formatting.)
  root.classList.toggle('book-format', s.bookFormat);
  root.classList.toggle('focus-mode', s.focusMode);
  root.classList.toggle('drop-cap', s.dropCap);
  root.style.setProperty('--r-custom-bg', s.customBg);
  root.style.setProperty('--r-custom-fg', s.customFg);
  root.style.setProperty('--r-texture-opacity', String(s.textureOpacity));
  root.style.setProperty('--r-bg-image-opacity', String(s.bgImage ? s.bgImageOpacity : 0));
  // (The picture and texture layers exist only when there is something on them: an empty full-screen layer
  // with a filter still costs the phone a composited surface on every scrolled frame.)
  root.dataset.bgImage = s.bgImage ? 'on' : '';
  root.style.setProperty('--r-bg-blur', `${s.bgBlur}px`);
  root.style.setProperty('--r-bg-shade', String(s.bgShade));
  root.style.setProperty('--r-bg-sat', String(s.bgSaturate));
  root.style.setProperty('--r-bg-pos', s.bgPosition);
  root.style.setProperty('--r-bg-size', s.bgFit === 'tile' ? 'auto' : s.bgFit);
  root.style.setProperty('--r-bg-repeat', s.bgFit === 'tile' ? 'repeat' : 'no-repeat');
  root.style.setProperty('--r-warmth', String(s.warmth));
  root.style.setProperty('--r-dim-overlay', String(s.dimOverlay));
  if (s.bgImage) void loadBgImage().then((u) => root.style.setProperty('--r-bg-image', u ? `url("${u}")` : 'none'));
  else root.style.setProperty('--r-bg-image', 'none');
  applyChrome(s);
  const latin = trial.latin ? `'${trial.latin}'` : familyFor(s.latinFont, LATIN);
  const arabic = trial.arabic ? `'${trial.arabic}'` : familyFor(s.arabicFont === 'mohanad' ? 'uthman' : s.arabicFont, ARABIC);   // ('mohanad', once offered, drew no Arabic letters: a kept choice of it reads in the default font)
  warmFonts(s);
  const fallback = "'Noto Naskh Arabic', Georgia, serif";
  root.style.setProperty('--r-font', s.latinFont === 'publisher' && !trial.latin ? 'inherit' : `${latin}, ${arabic}, ${fallback}`);
  root.style.setProperty('--r-font-rtl', s.arabicFont === 'publisher' && !trial.arabic ? 'inherit' : `${arabic}, ${latin}, ${fallback}`);
  const cjk = trial.cjk ? `'${trial.cjk}'` : familyFor(s.cjkFont, CJK);
  root.style.setProperty('--r-font-cjk', !trial.cjk && (s.cjkFont === 'system' || s.cjkFont === 'publisher') ? 'inherit' : `${cjk}, ${latin}, ${fallback}`);
  // Headings keep the default faces unless asked to follow the text's.
  root.style.setProperty('--r-font-head', s.headingsFont ? 'var(--r-font)' : (s.latinFont === 'publisher' ? 'inherit' : `${LATIN.merriweather}, ${ARABIC.uthman}, ${fallback}`));
  root.style.setProperty('--r-font-head-rtl', s.headingsFont ? 'var(--r-font-rtl)' : (s.arabicFont === 'publisher' ? 'inherit' : `${ARABIC.uthman}, ${LATIN.lora}, ${fallback}`));
  root.style.setProperty('--r-size', `${s.fontSize}px`); root.style.setProperty('--r-weight', String(s.fontWeight || 400));
  root.style.setProperty('--r-lh', String(s.lineHeight));
  root.style.setProperty('--r-para', `${s.paragraphSpacing}em`);
  root.style.setProperty('--r-width', `${s.textWidth}px`);
  root.style.setProperty('--r-margin', `${s.margin}px`);
  root.dataset.align = s.align;
  root.style.setProperty('--r-align', s.align === 'smart' || s.align === 'justify' ? 'justify' : s.align === 'center' ? 'center' : 'start');
  root.style.setProperty('--r-word', s.wordSpacing ? `${s.wordSpacing}em` : 'normal');
  // (Justified text: its spaces this much narrower, and the widest stretch beyond a space allowed — src/ui/smartjustify.ts.)
  const gap = JUSTIFY_GAP[s.justifyGap] ?? JUSTIFY_GAP.medium;
  root.style.setProperty('--r-word-n', `${s.wordSpacing || 0}em`);
  root.style.setProperty('--r-justify-ws', `${gap[0]}em`);
  root.style.setProperty('--r-gap-max', String(gap[1]));
  root.style.setProperty('--r-letter', s.letterSpacing ? `${s.letterSpacing}em` : 'normal'); root.style.setProperty('--r-letter-n', `${s.letterSpacing || 0}em`);
  root.style.setProperty('--r-hyphens', s.hyphenate ? 'auto' : 'manual');
  root.classList.toggle('publisher-styles', s.publisherStyles);
  applyCustomCss(s.customCss);
}


// The reader's own CSS, as Moon+ allows: every rule is scoped to the book's text, so `p { text-indent: 2em }`
// touches paragraphs of the book and nothing of the app. `body` and `html` mean the text as a whole.
let lastCss: string | undefined;
function applyCustomCss(css: string): void {
  if (css === lastCss) return;
  lastCss = css;
  let el = document.getElementById('kr-user-css') as HTMLStyleElement | null;
  if (!css.trim()) { el?.remove(); return; }
  if (!el) { el = document.createElement('style'); el.id = 'kr-user-css'; document.head.appendChild(el); }
  el.textContent = scopeCss(css, '.reader .kr-content');
}
export function scopeCss(css: string, scope: string): string {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const scopeSel = (sel: string) => sel.split(',').map((x) => { const s2 = x.trim(); if (!s2) return ''; if (/^(html|body)$/i.test(s2)) return scope; return `${scope} ${s2.replace(/^(html|body)\s+/i, '')}`; }).filter(Boolean).join(', ');
  // A small walk over the braces: plain rules get their selectors scoped; @media / @supports blocks are kept
  // and the rules inside them scoped; other @-rules (fonts, keyframes) are kept as they are.
  const walk = (text: string): string => {
    let out = ''; let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i); if (open < 0) break;
      const head = text.slice(i, open).trim();
      let depth = 1, j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth++; else if (text[j] === '}') depth--; j++; }
      const body = text.slice(open + 1, j - 1);
      if (!head) { i = j; continue; }
      if (/^@(media|supports|container)/i.test(head)) out += `${head} {\n${walk(body)}\n}\n`;
      else if (head.startsWith('@')) out += `${head} {${body}}\n`;
      else out += `${scopeSel(head)} {${body}}\n`;
      i = j;
    }
    return out;
  };
  return walk(src);
}
