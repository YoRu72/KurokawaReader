// A backup another app handed in («Open with», «Share»), on its way to the page that looks at it.
let file: File | null = null;
export function giveBackup(f: File): void { file = f; window.dispatchEvent(new Event('kt-manga-backup')); }
export function takeBackup(): File | null { const f = file; file = null; return f; }
