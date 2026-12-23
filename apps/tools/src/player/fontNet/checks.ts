// What counts as a site's check for the fonts' sources: what the app's one table of checks says (siteChecks.ts), and a
// plain «forbidden» with nothing on it, which the user's own window may still pass. (A plain 429 or 503 is a busy site,
// and a country shut out or a blocked address has nothing to pass: the user would open it and find nothing.)
import { setJudge } from '../../../../../shared/font-ts/fetcher';
import { judge } from '../../siteChecks';

setJudge((a) => { const v = judge(a); return v.family === 'check' || v.kind === '403'; });
