// The search page's search (shared/font-ts/search.ts) over the player's own sources and fonts.
import * as Find from '../../../../../shared/font-ts/search';
import { engine } from './index';

export { relevance } from '../../../../../shared/font-ts/search';
export type { FoundFont, FoundPlace, SearchProgress } from '../../../../../shared/font-ts/search';
export type SearchOpts = Omit<Find.SearchOpts, 'installed'> & { /** The computer's installed fonts looked through too. */ computer?: boolean };
const installed = async (): Promise<{ names: string[]; ref: string }[]> => (await (await import('../fonts')).systemFonts()).map((f) => ({ names: f.families, ref: `path:${f.path}` }));
export const searchFonts = (query: string, on?: (found: Find.FoundFont[], p: Find.SearchProgress) => void, { computer, ...o }: SearchOpts = {}): Promise<Find.FoundFont[]> => Find.searchFonts(engine, query, on, { ...o, ...(computer ? { installed } : {}) });
