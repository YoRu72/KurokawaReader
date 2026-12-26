export const REPO_SCHEME = /^(?:kurokawatools:\/\/repo|(?:tachiyomi|mihon):\/\/add-repo)\/?\?/i;
const LIST = /^(?!(?!https?:)[a-z][\w+.-]*:(?!\s|https?:))(?:(?!https?:\/\/)[^])*https?:\/\/(?:[^\s"'<>?#]+\/index\.(?:pb|min\.json)|(?:[\w-]+\.)*(?:githubusercontent\.com|github\.com|github\.io)\/[^\s"'<>?#]+\/repo\.json)(?![\w/-])/i;
export const isRepoLink = (text: string): boolean => { const s = text.trim(); return REPO_SCHEME.test(s) || LIST.test(s); };
