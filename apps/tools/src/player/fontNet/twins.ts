// Open stand-ins for faces that are on no open source: each with the same widths and heights as the face it stands for
// (a line keeps its length and its breaks). A face with no such twin is left as «not found». Used only when every
// source has answered «not found» for the face asked, and never silently: the row says what stands in for it.
import { normFamily } from './normalise';

const TWINS: Record<string, string | null> = {
  'Arial': 'Arimo', 'Helvetica': 'Arimo', 'Times New Roman': 'Tinos', 'Courier New': 'Cousine',
  'Calibri': 'Carlito', 'Cambria': 'Caladea', 'Georgia': 'Gelasio',
  'Verdana': null, 'Tahoma': null, 'Trebuchet MS': null,
};
const BY = new Map(Object.entries(TWINS).map(([k, v]) => [normFamily(k), v]));

/** The open stand-in for a family (null: none, or not one of the faces listed). */
export const twinOf = (family: string): string | null => BY.get(normFamily(family)) ?? null;