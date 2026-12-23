// Which links are surely a repository of extensions, whoever hands them over — small, for the start of the app; what is
// behind one is read in repos.ts.
/** Links made to add a repository to an app of this kind (`add-repo` is what repositories' own pages write). */
export const REPO_SCHEME = /^(?:kurokawatools:\/\/repo|(?:tachiyomi|mihon):\/\/add-repo)\/?\?/i;
// (The first link in what was shared; a link of another kind that carries an address — one that adds an add-on, a magnet —
// is not one. `repo.json` is a common name: only where repositories are kept.)
const LIST = /^(?!(?!https?:)[a-z][\w+.-]*:(?!\s|https?:))(?:(?!https?:\/\/)[^])*https?:\/\/(?:[^\s"'<>?#]+\/index\.(?:pb|min\.json)|(?:[\w-]+\.)*(?:githubusercontent\.com|github\.com|github\.io)\/[^\s"'<>?#]+\/repo\.json)(?![\w/-])/i;
export const isRepoLink = (text: string): boolean => { const s = text.trim(); return REPO_SCHEME.test(s) || LIST.test(s); };
