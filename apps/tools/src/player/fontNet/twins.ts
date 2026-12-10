// Open stand-ins for faces that are on no open source: each with the same widths and heights as the face it stands for
// (a line keeps its length and its breaks). A face with no such twin is left as «not found». Used only when every
// source has answered «not found» for the face asked, and never silently: the row says what stands in for it.
// Commercial Arabic faces common in subtitle files have no open twin: they are drawn in the app's own Arabic font
// (Uthman Taha Naskh, bundled — nothing is fetched for them), and the row says so.
import { isBlocked, normFamily } from './normalise';
import { UTHMAN_LABEL } from '../fontResolve';

const TWINS: Record<string, string | null> = {
  'Arial': 'Arimo', 'Helvetica': 'Arimo', 'Times New Roman': 'Tinos', 'Courier New': 'Cousine',
  'Calibri': 'Carlito', 'Cambria': 'Caladea', 'Georgia': 'Gelasio',
  'Verdana': null, 'Tahoma': null, 'Trebuchet MS': null,
};
const BY = new Map(Object.entries(TWINS).map(([k, v]) => [normFamily(k), v]));
/** Arabic faces sold, or shipped only with an operating system or an office suite, that subtitle files often ask for. */
const ARABIC = ['Adobe Arabic', 'Traditional Arabic', 'Simplified Arabic', 'Simplified Arabic Fixed', 'Arabic Typesetting', 'Sakkal Majalla', 'Segoe UI Arabic', 'Arial Arabic', 'Times New Roman Arabic', 'Arabic Transparent', 'Andalus', 'Aldhabi', 'Urdu Typesetting', 'Microsoft Uighur', 'Al Bayan', 'Geeza Pro', 'Baghdad', 'Nadeem', 'Damascus', 'DecoType Naskh', 'DecoType Thuluth', 'Diwani Letter', 'Diwani Simple Striped', 'Kufi Standard GK', 'Al Tarikh', 'Mishafi', 'Farah', 'Waseem', 'Myriad Arabic', 'Adobe Naskh', 'Noto Nastaliq Urdu UI', 'AL-Mohanad', 'AL-Mateen', 'AL-Gemah-Alhoda', 'AGA Arabesque', 'Hacen Tunisia', 'Hacen Maghreb', 'Hacen Algeria', 'Hacen Liner Print-out', 'GE SS Two', 'GE SS Text', 'GE Dinar One', 'Droid Arabic Kufi', 'Droid Arabic Naskh', 'Mudir MT', 'Kufi Arabic', 'Shorooq', 'B Nazanin', 'B Titr', 'B Yekan', 'B Mitra', 'B Lotus', 'B Koodak', 'B Zar', 'B Traffic', 'IRANSans', 'Neirizi', 'KacstOne', 'KacstBook', 'KacstArt', 'KacstLetter', 'KacstNaskh', 'KacstQurn', 'KacstTitle', 'KacstDecorative', 'KacstFarsi', 'KacstPoster'];
const ARABIC_BY = new Set(ARABIC.map(normFamily));

/** The open stand-in for a family (null: none, or not one of the faces listed). */
export const twinOf = (family: string): string | null => BY.get(normFamily(family)) ?? null;
/** The app's own Arabic font, as the user reads its name, for an Arabic face listed above or a family never fetched
 *  (normalise.ts isBlocked) — null for any other. Bundled: drawn without a fetch, as the player draws every face it
 *  does not have. */
export const bundledTwinOf = (family: string): string | null => (ARABIC_BY.has(normFamily(family)) || isBlocked(family) ? UTHMAN_LABEL : null);
