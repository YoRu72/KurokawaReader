// The DOM helpers, in one place to import from: ui/domCore.ts (what the first screen draws with) and ui/domMore.ts (sheets
// and the rest). Only passes them on, so a name of the first never brings the second into the start — scripts/build.mjs DOORS.
export * from './domCore';
export * from './domMore';
